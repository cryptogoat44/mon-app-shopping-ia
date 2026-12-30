import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Le robots.txt des boutiques (vérification des prix la nuit), sans réseau :
// les règles du standard, et ce qu'on fait quand le fichier manque.
const { httpsRequest } = vi.hoisted(() => ({ httpsRequest: vi.fn() }));
vi.mock("node:https", () => ({ default: { request: httpsRequest } }));
vi.mock("node:dns/promises", () => {
  const lookup = async () => [{ address: "93.184.215.14", family: 4 }];
  return { lookup, default: { lookup } };
});

import { BRAND_HTTP_TOKEN } from "../src/lib/brand.js";
import { fetchRobots, parseRobots, robotsAllow } from "../src/lib/robotsTxt.js";

const PAGE = "https://boutique.example/fr/vestes/nuage-07?variant=42";
const allowed = (text: string, url = PAGE) => robotsAllow(parseRobots(text), url);

describe("robots.txt : les règles", () => {
  it("sans règle, ou « Disallow: » vide : permis", () => {
    for (const text of ["", "# rien", "User-agent: *\nDisallow:", "<html><body>Page introuvable</body></html>", "Disallow: /"]) expect(allowed(text), text).toBe(true);
  });

  it("tout refusé à tous les robots : refusé", () => {
    expect(allowed("User-agent: *\nDisallow: /")).toBe(false);
    expect(allowed("\uFEFFuser-agent : *\r\ndisallow : /  # tout\r\n")).toBe(false);
  });

  it("le groupe qui nomme notre robot remplace celui de tous les robots, sans tenir compte de la casse", () => {
    expect(allowed(`User-agent: *\nDisallow: /\n\nUser-agent: ${BRAND_HTTP_TOKEN.toUpperCase()}\nDisallow: /compte`)).toBe(true);
    expect(allowed(`User-agent: *\nAllow: /\n\nUser-agent: ${BRAND_HTTP_TOKEN}/1.0\nDisallow: /`)).toBe(false);
    // Un groupe pour plusieurs robots ; deux groupes pour le même nom se cumulent.
    expect(allowed(`User-agent: autre\nUser-agent: ${BRAND_HTTP_TOKEN}\nDisallow: /fr/`)).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /panier\n\nUser-agent: *\nDisallow: /fr/")).toBe(false);
    // Un groupe pour un autre robot ne nous concerne pas.
    expect(allowed("User-agent: GPTBot\nDisallow: /")).toBe(true);
  });

  it("la règle la plus longue gagne ; à longueur égale, « Allow »", () => {
    expect(allowed("User-agent: *\nDisallow: /fr/\nAllow: /fr/vestes/")).toBe(true);
    expect(allowed("User-agent: *\nAllow: /fr/\nDisallow: /fr/vestes/")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /fr/vestes\nAllow: /fr/vestes")).toBe(true);
  });

  it("« * » et « $ »", () => {
    expect(allowed("User-agent: *\nDisallow: /*?variant=")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /*/vestes/")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /*.pdf$")).toBe(true);
    expect(allowed("User-agent: *\nDisallow: /*42$")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /fr$")).toBe(true);
    expect(allowed("User-agent: *\nDisallow: /fr$", "https://boutique.example/fr")).toBe(false);
  });

  it("lettres accentuées, écrites ou encodées : la même adresse", () => {
    const url = "https://boutique.example/été/robe";
    expect(allowed("User-agent: *\nDisallow: /été/", url)).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /%c3%a9t%c3%a9/", url)).toBe(false);
  });

  it("Crawl-delay lu pour notre groupe seulement ; illisible : ignoré", () => {
    expect(parseRobots("User-agent: *\nCrawl-delay: 30\nDisallow: /panier").delay).toBe(30);
    expect(parseRobots("User-agent: autre\nCrawl-delay: 30").delay).toBeNull();
    expect(parseRobots("User-agent: *\nCrawl-delay: bientôt").delay).toBeNull();
  });

  it("une règle pleine d'étoiles ne bloque jamais le serveur", () => {
    const started = Date.now();
    allowed(`User-agent: *\nDisallow: /${"*a".repeat(5_000)}$`, `https://boutique.example/${"a".repeat(4_000)}b`);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe("robots.txt : la lecture", () => {
  let answer: { status: number; body?: string } | Error;
  beforeEach(() => {
    httpsRequest.mockReset();
    httpsRequest.mockImplementation((_url: URL, _options: unknown, callback: (response: Readable) => void) => {
      const request = Object.assign(new EventEmitter(), {
        end: () =>
          setImmediate(() => {
            if (answer instanceof Error) request.emit("error", answer);
            else callback(Object.assign(Readable.from(answer.body ? [Buffer.from(answer.body)] : []), { statusCode: answer.status, headers: { "content-type": "text/plain" } }));
          }),
        destroy: () => undefined,
      });
      return request;
    });
  });

  it("à la racine du site, avec l'identité de notre robot et rien d'autre", async () => {
    answer = { status: 200, body: "User-agent: *\nDisallow: /fr/" };
    expect(robotsAllow(await fetchRobots(PAGE), PAGE)).toBe(false);
    expect(httpsRequest).toHaveBeenCalledTimes(1);
    const [url, options] = httpsRequest.mock.calls[0]! as [URL, { headers: Record<string, string> }];
    expect(String(url)).toBe("https://boutique.example/robots.txt");
    expect(options.headers["user-agent"]).toContain(BRAND_HTTP_TOKEN);
    expect(Object.keys(options.headers).map((name) => name.toLowerCase()).filter((name) => /cookie|referer|authorization/.test(name))).toEqual([]);
  });

  it("pas de fichier : permis ; refus, limite, panne ou silence : rien n'est lu", async () => {
    for (const status of [404, 410, 400]) {
      answer = { status };
      expect(robotsAllow(await fetchRobots(PAGE), PAGE), String(status)).toBe(true);
    }
    for (const status of [401, 403, 429, 451, 500, 503]) {
      answer = { status };
      expect(robotsAllow(await fetchRobots(PAGE), PAGE), String(status)).toBe(false);
    }
    answer = new Error("injoignable");
    expect(robotsAllow(await fetchRobots(PAGE), PAGE)).toBe(false);
  });
});
