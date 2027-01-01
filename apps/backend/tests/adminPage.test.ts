import { existsSync, readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_FINGERPRINT } from "../src/lib/admin/pageFingerprint.js";
import { PAGE_FILES, PAGE_FOLDER, pageFingerprint } from "../scripts/lib/empreintePageAdmin.js";

// La page du site d'administration et son relais chez Cloudflare (apps/admin).
// Ces fichiers partent tels quels, sans construction : ce qui est lu ici est ce
// qui sera servi. Le relais est essayé pour de vrai, seul le réseau est imité.
const ADMIN = new URL("../../admin/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, ADMIN), "utf8");
const script = read("public/admin.js");
const html = read("public/index.html");
const css = read("public/admin.css");
const relayText = read("relais.js");
const settingsText = read("wrangler.toml");

// Du JavaScript ordinaire, hors de TypeScript : l'adresse calculée évite d'en décrire les types.
const relay = (await import(new URL("relais.js", ADMIN).href)) as {
  default: { fetch: (request: Request, env: unknown) => Promise<Response>; scheduled: (event: unknown, env: unknown, context: { waitUntil: (work: Promise<unknown>) => void }) => Promise<void> };
  PAGE_HEADERS: Record<string, string>;
  isPassageHour: (at: number) => boolean;
  passage: (env: unknown, at: number) => Promise<string>;
};

const SITE = "https://page-essai.exemple";
const SERVER = "https://serveur-essai.exemple";
const DSN = "https://cleessai@capteur-essai.exemple/42";
const PASS = "tete.corps.signature";
const env = { SERVER_URL: SERVER, SENTRY_DSN: DSN, ASSETS: { fetch: async () => new Response("la page", { headers: { "content-type": "text/html" } }) } };

let calls: { url: string; init: RequestInit }[] = [];
let answer: (url: string) => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  answer = () => Response.json({ ok: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return answer(String(url));
  });
});
afterEach(() => vi.unstubAllGlobals());

const ask = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) => relay.default.fetch(new Request(`${SITE}${path}`, { ...init, headers }), env);
const post = (path: string, headers: Record<string, string> = {}, body = "{}") => ask(path, { "content-type": "application/json", origin: SITE, "cf-access-jwt-assertion": PASS, ...headers }, { method: "POST", body });

describe("Les fichiers de la page", () => {
  it("sont ceux que le serveur connaît (sinon : npx tsx scripts/empreinte-page-admin.ts)", () => {
    expect(PAGE_FINGERPRINT).toBe(pageFingerprint());
    expect(script).toContain(`const PAGE_FILES = [${PAGE_FILES.map((name) => `"/${name}"`).join(", ")}];`);
  });

  it("n'écrivent jamais de HTML en texte et ne gardent rien dans le navigateur", () => {
    expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|srcdoc|\beval\(|new Function|javascript:/);
    expect(script).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|serviceWorker|console\./);
  });

  it("ne chargent rien d'ailleurs, et n'ont ni script ni style écrits dans la page", () => {
    expect(html).not.toMatch(/<style|style=|\son\w+=|https?:|<script(?![^>]*\ssrc="\/)/);
    expect(css).not.toMatch(/https?:|@import|url\("(?!\/polices\/)/);
    expect(script.replace("http://www.w3.org/2000/svg", "")).not.toMatch(/https?:|\bimport\b/);
    for (const [, path] of `${html}${css}`.matchAll(/(?:src|href)="(\/[^"]+)"|url\("(\/[^"]+)"\)/g)) if (path) expect(existsSync(new URL(`.${path}`, PAGE_FOLDER)), path).toBe(true);
    for (const [, path] of css.matchAll(/url\("(\/[^"]+)"\)/g)) expect(existsSync(new URL(`.${path}`, PAGE_FOLDER)), path).toBe(true);
  });

  it("n'appellent que des adresses que le serveur a, et que le relais laisse passer", () => {
    const wanted = new Set([...script.matchAll(/(?:sessionApi|api)\("(\/[a-z/-]+)"/g)].map((match) => match[1]!));
    const routes = ["admin.ts", "adminInstallation.ts", "adminRetours.ts", "adminDonnees.ts"].map((name) => readFileSync(new URL(`../src/routes/${name}`, import.meta.url), "utf8")).join("");
    const known = new Set([...routes.matchAll(/path: "(\/[a-z/-]+)"/g)].map((match) => match[1]!));
    expect([...wanted].sort()).toEqual([...known].sort());
  });

  it("savent nommer tout ce que le serveur écrit au journal", () => {
    const sql = readFileSync(new URL("../supabase/migrations/0070_site_administration.sql", import.meta.url), "utf8");
    const actions = new Set([...sql.matchAll(/'(session_ouverte|session_fermee|code_refuse|cinq_codes_refuses|arret_urgence|site_rouvert|mode_absence|generateur_ajoute|generateur_retire|mot_de_passe_change)'/g)].map((match) => match[1]!));
    expect(actions.size).toBeGreaterThan(5);
    for (const action of [...actions, "generateur_ajoute", "generateur_retire", "mot_de_passe_change"]) expect(script, action).toContain(`case "${action}":`);
  });

  it("ne disent rien de personnel : le dépôt est public", () => {
    const files = readdirSync(ADMIN, { recursive: true, withFileTypes: true }).filter((file) => file.isFile() && /\.(js|html|css|toml)$/.test(file.name));
    expect(files.length).toBe(5);
    for (const file of files) {
      const text = readFileSync(`${file.parentPath}/${file.name}`, "utf8");
      expect(text, file.name).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
      expect(text, file.name).not.toMatch(/onrender\.com|[a-z0-9-]+\.workers\.dev|cloudflareaccess\.com|\b[0-9a-f]{32}\b|ingest\.\w+\.sentry/);
    }
    expect(settingsText).toMatch(/^name = "a-choisir"$/m);
    expect(settingsText).not.toMatch(/^\s*(account_id|SERVER_URL|SENTRY_DSN|routes?)\s*=/m);
  });

  it("ne renvoient qu'à des titres et des étapes qui existent dans le guide", () => {
    const guide = read("../../GUIDE-SITE-ADMIN.md");
    const texts = [script, read("../backend/src/lib/admin/alerts.ts"), read("../backend/src/routes/adminArret.ts")].join("\n");
    const titles = [...texts.matchAll(/guide, « ([^»]+?) »/g)].map((match) => `## ${match[1]}`);
    expect(new Set(titles)).toEqual(new Set(["## Rouvrir après un arrêt", "## Changer de mot de passe"]));
    for (const title of titles) expect(guide.split("\n")).toContain(title);
    expect(texts).toContain("guide, étape 14");
    expect(guide).toContain("## 14. Inscrivez-le comme administrateur");
  });

  it("ne sont pas un paquet du dépôt : aucune dépendance à installer", () => {
    expect(existsSync(new URL("package.json", ADMIN))).toBe(false);
    expect(readFileSync(new URL("../../../pnpm-workspace.yaml", import.meta.url), "utf8")).toContain('- "!apps/admin"');
  });
});

describe("Les en-têtes", () => {
  it("sont ceux du plan, mot pour mot", async () => {
    const response = await ask("/", { "cf-access-jwt-assertion": PASS });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("la page");
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-security-policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'",
      "strict-transport-security": "max-age=31536000",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-resource-policy": "same-origin",
      "x-robots-tag": "noindex, nofollow, noarchive",
    });
    for (const feature of ["camera", "microphone", "geolocation", "payment"]) expect(response.headers.get("permissions-policy")).toContain(`${feature}=()`);
  });

  it("accompagnent aussi les refus et les réponses du serveur", async () => {
    for (const response of [await ask("/"), await post("/api/admin/v1/etat"), await post("/api/inconnu")])
      for (const [name, value] of Object.entries(relay.PAGE_HEADERS)) expect(response.headers.get(name)).toBe(value);
  });
});

describe("Le relais", () => {
  it("ne montre rien sans laissez-passer : adresse d'aperçu, porte débranchée", async () => {
    for (const path of ["/", "/admin.js", "/index.html", "/api/admin/v1/etat"]) {
      const response = await ask(path);
      expect(response.status).toBe(403);
      expect(await response.text()).toBe("Entrée fermée.");
    }
    expect((await ask("/api/admin/v1/etat", { "x-admin-gate": PASS }, { method: "POST", body: "{}" })).status).toBe(403);
    expect(calls).toEqual([]);
    expect(settingsText).toMatch(/^preview_urls = false$/m);
    expect(settingsText).toMatch(/^run_worker_first = true$/m);
  });

  it("recopie le laissez-passer entier, et rien d'autre de personnel", async () => {
    await post("/api/admin/v1/journal", { "x-admin-session": "jeton", "x-admin-gate": "invente", cookie: "CF_Authorization=secret", authorization: "Bearer x", "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.7", "user-agent": "essai" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${SERVER}/api/admin/v1/journal`);
    expect(calls[0]!.init.redirect).toBe("manual");
    expect(Object.fromEntries(new Headers(calls[0]!.init.headers))).toEqual({
      "content-type": "application/json",
      origin: SITE,
      "user-agent": "essai",
      "x-admin-session": "jeton",
      "x-admin-gate": PASS,
      "cf-access-jwt-assertion": PASS,
    });
  });

  it("ne transmet que les demandes du site d'administration", async () => {
    for (const path of ["/api/me", "/api/admin/moderation/reports", "/api/admin/v1/../../me", "/api/admin/v1/%2e%2e/me", "/api/admin/v1/etat%0d%0a", "/api/admin/v10/etat", "/api/admin/v1/"]) expect((await post(path)).status, path).toBe(404);
    expect((await ask("/api/admin/v1/etat", { "cf-access-jwt-assertion": PASS })).status).toBe(404);
    // 8 Ko depuis l'étape 2 (31 décembre 2026), au lieu de 4 : une réponse de 2 000 caractères accentués doit passer.
    expect((await post("/api/admin/v1/etat", {}, "x".repeat(8_193))).status).toBe(413);
    expect(calls).toEqual([]);
    expect((await post("/api/admin/v1/retours/repondre", {}, JSON.stringify({ number: 214, text: "’".repeat(2_000), code: "123456" }))).status).toBe(200);
  });

  it("rend la réponse du serveur telle quelle, sans ses en-têtes", async () => {
    answer = () => new Response('{"error":"pass"}', { status: 403, headers: { "content-type": "application/json", "set-cookie": "a=b", "access-control-allow-origin": "*" } });
    const response = await post("/api/admin/v1/etat");
    expect([response.status, await response.text()]).toEqual([403, '{"error":"pass"}']);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("dit que le serveur ne répond pas : panne, page d'attente de l'hébergeur, renvoi ailleurs", async () => {
    answer = () => Promise.reject(new TypeError("fetch failed"));
    expect(await (await post("/api/admin/v1/etat")).json()).toEqual({ error: "server_down" });
    for (const strange of [new Response("<html>", { status: 502, headers: { "content-type": "text/html" } }), new Response(null, { status: 302, headers: { location: "https://ailleurs.exemple" } })]) {
      answer = () => strange;
      const response = await post("/api/admin/v1/etat");
      expect([response.status, await response.json()]).toEqual([502, { error: "server_down" }]);
    }
  });

  it("refuse un réglage absent ou sans chiffrement", async () => {
    for (const SERVER_URL of [undefined, "", "http://serveur-essai.exemple", "serveur-essai.exemple"]) {
      const request = new Request(`${SITE}/api/admin/v1/etat`, { method: "POST", body: "{}", headers: { "cf-access-jwt-assertion": PASS } });
      const response = await relay.default.fetch(request, { ...env, SERVER_URL });
      expect([response.status, await response.json()]).toEqual([503, { error: "relay_settings" }]);
    }
    expect(calls).toEqual([]);
  });
});

describe("La minuterie des deux passages", () => {
  const hours = /crons = \["0 ([\d,]+) \* \* \*"\]/.exec(settingsText)![1]!.split(",");

  it("travaille à 8 h et à 19 h à Paris, deux fois par jour, été comme hiver et les jours de changement d'heure", () => {
    const paris = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", hourCycle: "h23" });
    for (const day of ["2027-01-14", "2027-07-14", "2027-03-28", "2027-10-31"]) {
      const kept = hours.map((hour) => Date.parse(`${day}T${hour!.padStart(2, "0")}:00:00Z`)).filter((at) => relay.isPassageHour(at));
      expect(kept.map((at) => paris.format(at)), day).toEqual(["08 h", "19 h"]);
    }
  });

  const MORNING = Date.parse("2027-01-14T07:00:00Z");

  it("réveille le serveur, qui fait lui-même le reste", async () => {
    expect(await relay.passage(env, MORNING)).toBe("le serveur répond");
    expect(calls.map((call) => call.url)).toEqual([`${SERVER}/health/deep`]);
    expect(await relay.passage(env, MORNING - 3_600_000)).toBe("pas l'heure");
    expect(calls).toHaveLength(1);
  });

  it("écrit à Sentry après trois essais sans réponse, sans donner aucune adresse", async () => {
    answer = (url) => (url.startsWith(SERVER) ? new Response("", { status: 503 }) : new Response("{}"));
    const works: Promise<unknown>[] = [];
    await relay.default.scheduled({ scheduledTime: MORNING }, env, { waitUntil: (work) => void works.push(work) });
    expect(await Promise.all(works)).toEqual(["alerte envoyée"]);
    expect(calls.map((call) => call.url)).toEqual([...Array(3).fill(`${SERVER}/health/deep`), "https://capteur-essai.exemple/api/42/envelope/"]);
    const sent = calls.at(-1)!.init;
    expect(new Headers(sent.headers).get("x-sentry-auth")).toContain("sentry_key=cleessai");
    const [head, item, event] = String(sent.body).trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({ event_id: head!.event_id, level: "error", message: "Administration : le serveur ne répond pas" });
    expect(String(sent.body)).not.toContain("exemple");
  });

  it("échoue bruyamment si Sentry refuse, pour que Cloudflare le montre", async () => {
    answer = () => new Response("", { status: 500 });
    await expect(relay.passage(env, MORNING)).rejects.toThrow("Sentry a répondu 500");
  });
});

it("Le relais ne contient aucun secret et n'écrit rien dans le journal de Cloudflare", () => {
  expect(relayText).not.toMatch(/console\.|eyJ|sk_|re_[A-Za-z0-9]{10}/);
});
