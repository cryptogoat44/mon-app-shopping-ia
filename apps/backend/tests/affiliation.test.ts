import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Affiliation (30 décembre 2026, AFFILIATE_ENABLED, éteinte par défaut), sans
// base ni réseau : quels liens peuvent être affiliés, pour qui, et la preuve
// que rien ne change pour les autres.
const { switches } = vi.hoisted(() => ({ switches: { on: true, publisher: "424242" as string | undefined, token: "cle-inventee" as string | undefined } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  const values: Record<string, () => unknown> = { AFFILIATE_ENABLED: () => switches.on, AWIN_PUBLISHER_ID: () => switches.publisher, AWIN_API_TOKEN: () => switches.token };
  return { env: new Proxy(original.env, { get: (target, key) => (values[String(key)] ? values[String(key)]!() : target[key as keyof typeof target]) }) };
});

import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { awinDomains, readAwinProgramme, readAwinProgrammes, refreshAwin, resetAwin, startAwin, usableAwinProgrammes } from "../src/lib/affiliation/awin.js";
import { AWIN_CALL_GAP_MS, AwinError } from "../src/lib/affiliation/awinApi.js";
import { affiliateChoice, forgetAffiliateChoice } from "../src/lib/affiliation/consent.js";
import { resetPurchasesProbe } from "../src/lib/affiliation/purchases.js";
import { PROGRAMMES_FRESH_MS, affiliateLinkFor, affiliateSites, clickReference, programmeDomain, resetProgrammes, setReadProgrammes, type Programme } from "../src/lib/affiliation/programmes.js";
import { addAffiliateLinksToReplies, withAffiliateLinks } from "../src/lib/affiliation/replyLinks.js";
import { PROGRAMMES_AFFILIATION, REPOSER_LA_QUESTION_APRES_MOIS, RESEAUX, type ProgrammeAffilie } from "../src/listes/programmesAffiliation.js";
import affiliationRoutes from "../src/routes/affiliation.js";
import { fakeSupabase } from "./fakeSupabase.js";

const SRC = join(__dirname, "../src");
const ALICE = "a0000000-0000-4000-8000-000000000001";
const PAGE = "https://www.maison-riviere.example/vestes/nuage-07?couleur=ivoire";
const LISTE: ProgrammeAffilie = {
  boutique: "Maison Rivière",
  adresses: ["maison-riviere.example"],
  reseau: "partnerize",
  lien: "https://prf.hn/click/camref:1234abcde/pubref:{ref}/destination:{page}",
};
const linked = (page: string) => `https://prf.hn/click/camref:1234abcde/pubref:${clickReference(page)}/destination:${encodeURIComponent(page)}`;

const awin = (name: string, domains: string[]): Programme => ({ network: "awin", name, domains, link: (page) => `https://${name}.example/?p=${encodeURIComponent(page)}` });

beforeEach(() => {
  Object.assign(switches, { on: true, publisher: "424242", token: "cle-inventee" });
  resetProgrammes([LISTE]);
  forgetAffiliateChoice(ALICE);
});
afterEach(async () => {
  await resetAwin();
  resetProgrammes();
});

/** Ce que doit respecter chaque ligne de la liste écrite à la main. */
function entryProblems(entry: ProgrammeAffilie): string[] {
  const problems: string[] = [];
  if (!RESEAUX[entry.reseau]?.test(entry.lien)) problems.push("le lien n'est pas celui de ce réseau");
  if (entry.lien.split("{page}").length !== 2) problems.push("{page} doit être là, une seule fois");
  if (entry.lien.split("{ref}").length > 2) problems.push("{ref} une fois au plus");
  if (/\{(?!page\}|ref\})/.test(entry.lien)) problems.push("repère inconnu");
  if (entry.adresses.length === 0) problems.push("aucune adresse");
  for (const address of entry.adresses) if (programmeDomain(address) !== address) problems.push(`adresse mal écrite : ${address}`);
  resetProgrammes([entry]);
  for (const address of entry.adresses) if (affiliateLinkFor(`https://${address}/page`) === null) problems.push(`site qui ne peut pas être affilié : ${address}`);
  return problems;
}

describe("la liste écrite à la main (listes/programmesAffiliation.ts)", () => {
  it("chaque ligne est juste, et aucun site n'est écrit deux fois", () => {
    for (const entry of PROGRAMMES_AFFILIATION) expect(entryProblems(entry), entry.boutique).toEqual([]);
    const sites = PROGRAMMES_AFFILIATION.flatMap((entry) => entry.adresses);
    expect(new Set(sites).size).toBe(sites.length);
  });

  it("le contrôle repère une ligne fausse, et accepte l'exemple", () => {
    expect(entryProblems(LISTE)).toEqual([]);
    expect(entryProblems({ ...LISTE, lien: "https://autre.example/{page}" })).not.toEqual([]);
    expect(entryProblems({ ...LISTE, lien: "https://prf.hn/click/camref:1/destination:" })).not.toEqual([]);
    expect(entryProblems({ ...LISTE, adresses: ["https://www.maison-riviere.example"] })).not.toEqual([]);
    // « Seconde main de luxe » : sa feuille dit qu'aucun de ses liens n'est affilié.
    expect(entryProblems({ ...LISTE, adresses: ["vestiairecollective.com"] })).not.toEqual([]);
  });
});

describe("quel lien peut être affilié", () => {
  it("la page d'une boutique du programme, avec ou sans « www. » et sous-domaine ; la page arrive entière", () => {
    expect(affiliateLinkFor(PAGE)).toBe(linked(PAGE));
    const sub = "https://fr.maison-riviere.example/p/1";
    expect(affiliateLinkFor(sub)).toBe(linked(sub));
    expect(decodeURIComponent(affiliateLinkFor(PAGE)!.split("/destination:")[1]!)).toBe(PAGE);
  });

  it("tout autre site : le lien direct, même au nom ressemblant", () => {
    for (const url of ["https://autre.example/p", "https://fausse-maison-riviere.example/p", "https://maison-riviere.example.pirate.test/p", "https://pirate.test/?u=maison-riviere.example"])
      expect(affiliateLinkFor(url), url).toBeNull();
  });

  it("jamais Google, la revente de luxe, une adresse avec un mot de passe, ni une adresse qui n'en est pas une", () => {
    resetProgrammes([{ ...LISTE, adresses: ["google.com", "vestiairecollective.com", "maison-riviere.example"] }]);
    for (const url of [
      "https://www.google.com/shopping/product/1",
      "https://fr.vestiairecollective.com/p/1",
      "https://moi:secret@maison-riviere.example/p",
      "javascript:alert(1)",
      "pas une adresse",
      "",
      null,
      undefined,
    ])
      expect(affiliateLinkFor(url), String(url)).toBeNull();
    expect(affiliateSites().map(({ site }) => site)).not.toContain("vestiairecollective.com");
  });

  it("la publicité d'un autre (utm_…, gclid) est ôtée ; la couleur et la taille restent", () => {
    expect(affiliateLinkFor(`${PAGE}&taille=38&utm_source=google&gclid=abc`)).toBe(linked(`${PAGE}&taille=38`));
  });

  it("un lien trop long : le lien direct", () => {
    expect(affiliateLinkFor(`https://maison-riviere.example/${"é".repeat(600)}`)).toBeNull();
  });

  it("la référence du clic : courte, la même pour tous, sans rien du membre", () => {
    expect(clickReference(PAGE)).toMatch(/^s[0-9a-f]{16}$/);
    expect(clickReference(PAGE)).toBe(clickReference(PAGE));
    expect(readFileSync(join(SRC, "lib/affiliation/programmes.ts"), "utf8")).not.toMatch(/userId|user_id|\.email/);
  });

  it("le nom le plus précis l'emporte, la liste écrite à la main avant les programmes relus", () => {
    setReadProgrammes([awin("large", ["exemple.test", "maison-riviere.example"]), awin("precis", ["fr.exemple.test"])]);
    expect(affiliateLinkFor("https://fr.exemple.test/p")).toMatch(/^https:\/\/precis\./);
    expect(affiliateLinkFor("https://de.exemple.test/p")).toMatch(/^https:\/\/large\./);
    expect(affiliateLinkFor(PAGE)).toBe(linked(PAGE));
  });

  it("des programmes plus relus depuis 26 heures ne servent plus : liens directs", () => {
    setReadProgrammes([awin("large", ["exemple.test"])], 1_000);
    expect(affiliateLinkFor("https://exemple.test/p", 1_000 + PROGRAMMES_FRESH_MS - 1)).not.toBeNull();
    expect(affiliateLinkFor("https://exemple.test/p", 1_000 + PROGRAMMES_FRESH_MS)).toBeNull();
  });
});

describe("Awin : les programmes qui ont accepté Spotto", () => {
  const row = { id: 77, name: "Maison Rivière FR", status: "Active", displayUrl: "https://www.riviere.test", primaryRegion: { countryCode: "FR" }, validDomains: [{ domain: "riviere.test" }, { domain: "*.riviere.shop" }] };
  const open = { deeplinkEnabled: true, membershipStatus: "Joined" };

  it("les sites acceptés, quelle que soit leur écriture", () => {
    expect(awinDomains([{ domain: "https://www.a.test/fr" }, { domain: "*.b.test" }, "c.test", 4, null, { domain: "pas un site" }])).toEqual(["a.test", "b.test", "c.test"]);
    expect(awinDomains(undefined)).toEqual([]);
  });

  it("utilisable seulement si rejoint, actif, avec les liens vers une page précise et un site connu", () => {
    expect(readAwinProgramme(row, open)).toEqual({ id: 77, name: "Maison Rivière FR", domains: ["riviere.test", "riviere.shop"], french: true, why: null });
    expect(readAwinProgramme(row, { programmeInfo: open })?.why).toBeNull();
    expect(readAwinProgramme({ ...row, status: "Paused" }, open)?.why).toBe("inactive");
    expect(readAwinProgramme(row, { ...open, linkStatus: "Offline" })?.why).toBe("inactive");
    expect(readAwinProgramme(row, { ...open, membershipStatus: "Pending" })?.why).toBe("not_joined");
    expect(readAwinProgramme(row, { ...open, deeplinkEnabled: false })?.why).toBe("no_deep_link");
    expect(readAwinProgramme(row, null)?.why).toBe("deep_link_unknown");
    expect(readAwinProgramme({ ...row, validDomains: [], displayUrl: null }, open)?.why).toBe("no_domain");
    expect(readAwinProgramme({ ...row, validDomains: undefined }, open)?.domains).toEqual(["riviere.test"]);
    expect(readAwinProgramme({ name: "sans numéro" }, open)).toBeNull();
  });

  it("le lien : l'éditeur, la boutique, la référence, l'accord dit clairement, la page encodée une seule fois", () => {
    const [programme] = usableAwinProgrammes([readAwinProgramme(row, open)!], "424242");
    setReadProgrammes([programme!]);
    const page = "https://www.riviere.test/p?a=1&b=é";
    const url = new URL(affiliateLinkFor(page)!);
    expect(url.origin + url.pathname).toBe("https://www.awin1.com/cread.php");
    expect(Object.fromEntries(url.searchParams)).toEqual({ awinmid: "77", awinaffid: "424242", clickref: clickReference(new URL(page).href), cons: "1", ued: new URL(page).href });
  });

  it("deux programmes pour un même site : celui de la France d'abord", () => {
    const one = readAwinProgramme({ ...row, id: 5, primaryRegion: { countryCode: "GB" } }, open)!;
    expect(usableAwinProgrammes([one, readAwinProgramme(row, open)!], "1").map((programme) => programme.link("p", "r", null).includes("awinmid=77"))).toEqual([true, false]);
  });

  const answers = (list: unknown, details: Record<number, unknown>) => {
    const asked: { url: string; auth: string | null }[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      asked.push({ url, auth: new Headers(init?.headers).get("authorization") });
      const advertiser = Number(new URL(url).searchParams.get("advertiserId"));
      const body = advertiser ? details[advertiser] : list;
      return typeof body === "number" ? new Response("{}", { status: body }) : new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    return { asked, fetch: fake };
  };
  const account = { publisherId: "424242", token: "cle-inventee" };

  it("la lecture : la liste, puis un détail par programme, un appel toutes les 3,5 secondes ; les détails gardés un jour", async () => {
    const waits: number[] = [];
    const web = answers([row, { ...row, id: 78 }], { 77: open, 78: { ...open, deeplinkEnabled: false } });
    let now = 0;
    const tools = { fetch: web.fetch, wait: async (ms: number) => void waits.push(ms), now: () => now };
    expect((await readAwinProgrammes(account, tools)).map((programme) => programme.why)).toEqual([null, "no_deep_link"]);
    expect(waits).toEqual([AWIN_CALL_GAP_MS, AWIN_CALL_GAP_MS]);
    expect(AWIN_CALL_GAP_MS * 20).toBeGreaterThanOrEqual(60_000);
    expect(web.asked[0]).toEqual({ url: "https://api.awin.com/publishers/424242/programmes?relationship=joined", auth: "Bearer cle-inventee" });
    now = 6 * 60 * 60_000;
    await readAwinProgrammes(account, tools);
    expect(web.asked).toHaveLength(4);
    now = 25 * 60 * 60_000;
    await readAwinProgrammes(account, tools);
    expect(web.asked).toHaveLength(7);
  });

  it("clé refusée ou trop d'appels : arrêt aussitôt ; un seul détail illisible : ce programme reste en lien direct", async () => {
    const wait = async () => {};
    await expect(readAwinProgrammes(account, { fetch: answers(401, {}).fetch, wait })).rejects.toBeInstanceOf(AwinError);
    const busy = answers([row, { ...row, id: 78 }], { 77: 429, 78: open });
    await expect(readAwinProgrammes(account, { fetch: busy.fetch, wait })).rejects.toBeInstanceOf(AwinError);
    expect(busy.asked).toHaveLength(2);
    const partial = answers([row, { ...row, id: 78 }], { 77: 500, 78: open });
    expect((await readAwinProgrammes(account, { fetch: partial.fetch, wait })).map((programme) => programme.why)).toEqual(["deep_link_unknown", null]);
  });

  it("panne d'Awin : les programmes connus servent encore, et le journal ne montre jamais la clé", async () => {
    setReadProgrammes([awin("connu", ["exemple.test"])]);
    const lines: unknown[] = [];
    const log = { info: (...args: unknown[]) => void lines.push(args), warn: (...args: unknown[]) => void lines.push(args) } as unknown as FastifyInstance["log"];
    await refreshAwin({ log }, account, { fetch: answers(503, {}).fetch, wait: async () => {} });
    expect(affiliateLinkFor("https://exemple.test/p")).not.toBeNull();
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain("cle-inventee");
  });

  it("ne démarre que si l'interrupteur est allumé et le compte renseigné", () => {
    const log = { info: () => {}, warn: () => {} } as unknown as FastifyInstance["log"];
    const web = answers([], {});
    const tools = { fetch: web.fetch, wait: async () => {} };
    // La base sert aux récompenses (migration 0063, absente ici : tests/recompenses.test.ts).
    const server = { log, supabaseAdmin: fakeSupabase({}).db as never };
    switches.on = false;
    expect(startAwin(server, tools)).toBe(false);
    Object.assign(switches, { on: true, token: undefined });
    expect(startAwin(server, tools)).toBe(false);
    expect(web.asked).toHaveLength(0);
    switches.token = "cle-inventee";
    expect(startAwin(server, tools)).toBe(true);
    expect(startAwin(server, tools)).toBe(false);
  });
});

describe("le lien affilié posé dans la réponse", () => {
  it("pièce avec ses deux liens : seul le lien affilié change", () => {
    expect(withAffiliateLinks({ name: "Veste", merchantUrl: PAGE, affiliateUrl: PAGE })).toEqual({ name: "Veste", merchantUrl: PAGE, affiliateUrl: linked(PAGE) });
    expect(withAffiliateLinks({ merchantUrl: PAGE, affiliateUrl: null })).toEqual({ merchantUrl: PAGE, affiliateUrl: linked(PAGE) });
  });

  it("pièce avec un seul lien : il change, la mention suit, et le lien de la boutique reste à côté", () => {
    expect(withAffiliateLinks({ merchantUrl: PAGE, isAffiliate: false })).toEqual({ merchantUrl: linked(PAGE), isAffiliate: true, directUrl: PAGE });
  });

  it("dans une liste, au fond d'une réponse ; l'ordre et le reste intacts, l'original jamais modifié", () => {
    const reply = { total: 2, pieces: [{ merchantUrl: "https://autre.example/p", isAffiliate: false }, { merchantUrl: PAGE, isAffiliate: false, prix: 90 }], suite: { rien: null } };
    const before = structuredClone(reply);
    const after = withAffiliateLinks(reply);
    expect(after.pieces.map((piece) => piece.isAffiliate)).toEqual([false, true]);
    expect(after.pieces[0]).toBe(reply.pieces[0]);
    expect(after.suite).toBe(reply.suite);
    expect(reply).toEqual(before);
  });

  it("rien à affilier : la même réponse, sans copie ; un lien déjà affilié n'est jamais remplacé", () => {
    const reply = { pieces: [{ merchantUrl: "https://autre.example/p", isAffiliate: false }, { merchantUrl: null, isAffiliate: false }], le: new Date(0) };
    expect(withAffiliateLinks(reply)).toBe(reply);
    const already = { merchantUrl: PAGE, affiliateUrl: "https://reseau.example/clic" };
    expect(withAffiliateLinks(already)).toBe(already);
    const flagged = { merchantUrl: PAGE, isAffiliate: true };
    expect(withAffiliateLinks(flagged)).toBe(flagged);
    // Un objet qui parle d'une boutique sans être une pièce à ouvrir (ni `affiliateUrl`, ni `isAffiliate`).
    const other = { merchantUrl: PAGE };
    expect(withAffiliateLinks(other)).toBe(other);
  });
});

describe("pour qui : les membres qui ont accepté, personne d'autre", () => {
  async function appWith(options: { choice?: "granted" | "refused"; version?: string; user?: string | null; broken?: boolean; noPurchases?: boolean } = {}) {
    // 0068 et 0071 : présentes, sauf dans l'essai de la question.
    resetPurchasesProbe();
    const rpc = async (fn: string) => (fn === "reported_purchases_version" && !options.noPurchases ? { data: 2, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } });
    const db = fakeSupabase(options.broken ? { rpc, failRead: (table) => (table === "consents" ? { code: "22P02", message: "valeur inconnue" } : null) } : { rpc });
    if (options.choice) {
      // Un choix tout récent : un refus ancien repose la question (test suivant).
      const at = new Date().toISOString();
      db.table("consents").push({
        id: "c1",
        user_id: ALICE,
        type: "affiliate_links",
        granted_at: options.choice === "granted" ? at : null,
        revoked_at: options.choice === "granted" ? null : at,
        document_version: options.version ?? CONSENT_VERSIONS.affiliate_links,
        created_at: at,
      });
    }
    const app = Fastify({ logger: false });
    const user = options.user === undefined ? ALICE : options.user;
    app.decorateRequest("user", null);
    app.decorate("supabaseAdmin", db.db as never);
    app.decorate("requireAuth", (async () => {}) as never);
    app.decorate("rateLimit", (() => async () => {}) as never);
    app.addHook("onRequest", async (request) => {
      request.user = user ? { id: user, email: null } : null;
    });
    addAffiliateLinksToReplies(app);
    app.get("/piece", async () => ({ merchantUrl: PAGE, isAffiliate: false }));
    app.get("/refus", async (_request, reply) => reply.code(409).send({ merchantUrl: PAGE, isAffiliate: false }));
    await app.register(affiliationRoutes);
    return app;
  }
  const direct = { merchantUrl: PAGE, isAffiliate: false };
  const open = async (app: FastifyInstance, url = "/piece") => (await app.inject({ url })).json();

  it("accord donné : lien affilié et mention", async () => {
    expect(await open(await appWith({ choice: "granted" }))).toEqual({ merchantUrl: linked(PAGE), isAffiliate: true, directUrl: PAGE });
  });

  it("refus, jamais demandé, texte ancien, visiteur sans compte, base en panne (ou 0062 absente) : le lien direct", async () => {
    for (const options of [{ choice: "refused" as const }, {}, { choice: "granted" as const, version: "texte-ancien" }, { choice: "granted" as const, user: null }, { choice: "granted" as const, broken: true }]) {
      forgetAffiliateChoice(ALICE);
      expect(await open(await appWith(options)), JSON.stringify(options)).toEqual(direct);
    }
  });

  it("une réponse d'erreur n'est jamais touchée", async () => {
    expect(await open(await appWith({ choice: "granted" }), "/refus")).toEqual(direct);
  });

  it("la question : seulement devant les boutiques affiliées, et jamais après un choix récent", async () => {
    const status = async (options: Parameters<typeof appWith>[0]) => {
      forgetAffiliateChoice(ALICE);
      return open(await appWith(options), "/api/affiliation/status");
    };
    // La question nomme le réseau (texte de l'avocat, 30 décembre 2026) : celui que prendra vraiment le lien.
    const networks = ["Partnerize"];
    expect(await status({})).toEqual({ askFor: [{ site: "maison-riviere.example", network: "Partnerize" }], networks, granted: false });
    expect(await status({ choice: "granted" })).toEqual({ askFor: [], networks, granted: true });
    expect(await status({ choice: "refused" })).toEqual({ askFor: [], networks, granted: false });
    expect(await status({ broken: true })).toEqual({ askFor: [], networks, granted: false });
    // Elle dit aussi que la pièce s'ajoute à Mes achats : sans la migration qui le fait, elle ne se pose pas.
    expect(await status({ noPurchases: true })).toEqual({ askFor: [], networks: [], granted: false });
    switches.on = false;
    expect(await status({})).toEqual({ askFor: [], networks: [], granted: false });
    switches.on = true;
    resetProgrammes([]);
    expect(await status({})).toEqual({ askFor: [], networks: [], granted: false });
  });

  it("un refus : la question revient au bout d'un mois, jamais avant ; d'ici là et après, le lien reste direct", async () => {
    expect(REPOSER_LA_QUESTION_APRES_MOIS).toBe(1);
    const db = fakeSupabase({});
    const fastify = { supabaseAdmin: db.db } as never;
    const row = { id: "c1", user_id: ALICE, type: "affiliate_links", granted_at: null, revoked_at: null, document_version: CONSENT_VERSIONS.affiliate_links, created_at: "" };
    db.table("consents").push(row);
    const at = async (refused: string, now: string) => {
      row.created_at = refused;
      forgetAffiliateChoice(ALICE);
      return affiliateChoice(fastify, ALICE, Date.parse(now));
    };
    expect(await at("2026-12-30T10:00:00Z", "2027-01-30T09:59:59Z")).toBe("refused");
    expect(await at("2026-12-30T10:00:00Z", "2027-01-30T10:00:00Z")).toBe("none");
    // Le 31 : jusqu'au dernier jour du mois suivant, jamais dès le 3 mars.
    expect(await at("2027-01-31T10:00:00Z", "2027-02-28T09:59:59Z")).toBe("refused");
    expect(await at("2027-01-31T10:00:00Z", "2027-02-28T10:00:00Z")).toBe("none");
    expect(await at("illisible", "2030-01-01T00:00:00Z")).toBe("refused");
  });

  it("le lien juste après l'accord ; sans accord ou sans programme, le lien reçu", async () => {
    const ask = async (app: FastifyInstance, url: unknown) => app.inject({ method: "POST", url: "/api/affiliation/link", payload: { url } });
    const granted = await appWith({ choice: "granted" });
    expect((await ask(granted, PAGE)).json()).toEqual({ url: linked(PAGE), isAffiliate: true });
    expect((await ask(granted, "https://autre.example/p")).json()).toEqual({ url: "https://autre.example/p", isAffiliate: false });
    expect((await ask(granted, "javascript:alert(1)")).statusCode).toBe(400);
    forgetAffiliateChoice(ALICE);
    expect((await ask(await appWith({}), PAGE)).json()).toEqual({ url: PAGE, isAffiliate: false });
  });

  it("le choix est gardé en mémoire, puis relu dès qu'il change", async () => {
    const db = fakeSupabase({});
    const fastify = { supabaseAdmin: db.db } as never;
    expect(await affiliateChoice(fastify, ALICE)).toBe("none");
    db.table("consents").push({ id: "c1", user_id: ALICE, type: "affiliate_links", granted_at: "2026-12-30T10:00:00Z", revoked_at: null, document_version: CONSENT_VERSIONS.affiliate_links, created_at: "2026-12-30T10:00:00Z" });
    expect(await affiliateChoice(fastify, ALICE)).toBe("none");
    forgetAffiliateChoice(ALICE);
    expect(await affiliateChoice(fastify, ALICE)).toBe("granted");
    expect(readFileSync(join(SRC, "routes/account.ts"), "utf8")).toContain('consent.type === "affiliate_links")) forgetAffiliateChoice(userId);');
  });
});

describe("ce qui ne doit jamais arriver", () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith(".ts")).map((file) => file.split("\\").join("/"));
  const readersOf = (pattern: RegExp) => files.filter((file) => !file.startsWith("lib/affiliation/") && pattern.test(readFileSync(join(SRC, file), "utf8"))).sort();

  it("aucun classement, aucune recherche et aucune écriture ne connaît les programmes d'affiliation", () => {
    // Les derniers venus (30 décembre 2026) ne lisent que les achats signalés (purchases.ts) : l'export, le ménage, la route de l'app ;
    // et routes/awinNotifications.ts, qu'Awin appelle, les fait seulement relire.
    expect(readersOf(/from "[^"]*affiliation\//)).toEqual(["app.ts", "lib/exportData.ts", "lib/formulas/purge.ts", "routes/account.ts", "routes/affiliation.ts", "routes/awinNotifications.ts", "routes/productMatches.ts", "routes/reportedPurchases.ts", "server.ts"]);
    // Points 9 et 10 de l'avocat : la route du CLIC (jamais celle d'une recherche) lit l'accord du membre et si la boutique a un
    // programme, pour n'écrire la pièce que dans ce cas. Elle ne classe rien.
    const click = readFileSync(join(SRC, "routes/productMatches.ts"), "utf8");
    expect(click.match(/affiliateChoice\(|affiliateLinkFor\(/g)).toHaveLength(2);
    expect(click.indexOf("affiliateChoice(")).toBeGreaterThan(click.indexOf('"/api/product-matches/:id/click"'));
    expect(click.indexOf("affiliateLinkFor(")).toBeGreaterThan(click.indexOf('"/api/product-matches/:id/click"'));
    expect(readersOf(/from "[^"]*affiliation\/purchases/)).toEqual(["lib/exportData.ts", "lib/formulas/purge.ts", "routes/affiliation.ts", "routes/reportedPurchases.ts"]);
    expect(readersOf(/from "[^"]*programmesAffiliation/)).toEqual([]);
  });

  it("la base ne garde que des liens directs", () => {
    for (const file of readersOf(/from\("affiliate_links"\)\.insert/)) expect(readFileSync(join(SRC, file), "utf8"), file).toMatch(/network: "direct"/);
    expect(readFileSync(join(SRC, "routes/searches.ts"), "utf8")).toContain("affiliate_url: m.merchant_url");
  });

  it("éteinte, rien n'est branché : seule la valeur exacte « true » allume", () => {
    expect(readFileSync(join(SRC, "app.ts"), "utf8")).toContain("if (env.AFFILIATE_ENABLED) addAffiliateLinksToReplies(fastify);");
    expect(readFileSync(join(SRC, "env.ts"), "utf8")).toMatch(/AFFILIATE_ENABLED: z\s+\.string\(\)\s+\.optional\(\)\s+\.transform\(\(value\) => value === "true"\)/);
  });
});
