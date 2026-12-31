// Le relais du site d'administration (Cloudflare Worker). Il fait trois choses :
//
// 1. servir la page, avec ses en-têtes de sécurité, et seulement à qui arrive
//    par la porte (Cloudflare Access ajoute alors le laissez-passer) ;
// 2. transmettre les demandes de la page au serveur, en recopiant ENTIER le
//    laissez-passer signé. Il n'affirme rien : c'est le serveur qui vérifie la
//    signature. Pirater ce relais ne donne donc aucun droit ;
// 3. réveiller le serveur à 8 h et à 19 h, heure de Paris, et prévenir par
//    Sentry s'il ne répond pas.
//
// Aucun secret ici. Deux réglages, saisis chez Cloudflare et jamais dans ce
// dépôt, qui est public : SERVER_URL et SENTRY_DSN.

const PASS = "cf-access-jwt-assertion";
const API = /^\/api\/admin\/v1\/[a-z/-]{1,60}$/;
const BODY_MAX = 8192;
/** Le serveur gratuit met jusqu'à une minute à se réveiller. */
const SERVER_TIMEOUT_MS = 90_000;
/** Ce qui part au serveur, et rien d'autre : ni cookie, ni adresse IP. */
const FORWARDED = ["content-type", "origin", "user-agent", "x-admin-session"];

export const PAGE_HEADERS = {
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
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
};

function answer(status, body, contentType = "text/plain; charset=utf-8") {
  return new Response(body, { status, headers: { ...PAGE_HEADERS, "content-type": contentType } });
}
const refusal = (status, error) => answer(status, JSON.stringify({ error }), "application/json; charset=utf-8");

/** L'adresse du serveur, ou null si le réglage n'est pas une adresse https. */
function serverOrigin(env) {
  try {
    const url = new URL(env.SERVER_URL);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

async function relay(request, env, path, pass) {
  if (request.method !== "POST" || !API.test(path)) return refusal(404, "unknown");
  const server = serverOrigin(env);
  if (!server) return refusal(503, "relay_settings");
  const body = await request.arrayBuffer();
  if (body.byteLength > BODY_MAX) return refusal(413, "invalid");
  const headers = new Headers({ "x-admin-gate": pass, [PASS]: pass });
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let response;
  try {
    response = await fetch(`${server}${path}`, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
  } catch {
    return refusal(504, "server_down");
  }
  // Une page d'attente ou d'erreur de l'hébergeur n'est pas une réponse du serveur.
  if (!(response.headers.get("content-type") ?? "").startsWith("application/json")) return refusal(502, "server_down");
  return answer(response.status, await response.text(), "application/json; charset=utf-8");
}

async function page(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return answer(405, "");
  const file = await env.ASSETS.fetch(request);
  const headers = new Headers(file.headers);
  for (const [name, value] of Object.entries(PAGE_HEADERS)) headers.set(name, value);
  return new Response(file.body, { status: file.status, headers });
}

// ---- La minuterie ----

const PARIS_HOUR = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", hourCycle: "h23" });
/** Cloudflare compte en heure universelle : la minuterie se lève à 6, 7, 17 et
 * 18 h, et ne travaille que s'il est 8 h ou 19 h à Paris, été comme hiver. */
export const isPassageHour = (at) => [8, 19].includes(Number.parseInt(PARIS_HOUR.format(at), 10));

async function serverAnswers(server) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${server}/health/deep`, { redirect: "manual", signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
      if (response.ok) return true;
    } catch {
      // Encore endormi, ou en panne : on réessaie.
    }
  }
  return false;
}

/** Écrit directement à Sentry, qui envoie un e-mail. Son adresse d'envoi n'est
 * pas un secret : elle ne permet que d'écrire. */
export async function tellSentry(dsn, message) {
  const url = new URL(dsn);
  const project = url.pathname.replace(/^\//, "");
  const id = crypto.randomUUID().replaceAll("-", "");
  const day = new Date().toISOString().slice(0, 10);
  const event = { event_id: id, timestamp: Date.now() / 1000, level: "error", platform: "other", message, tags: { alerte: "administration", geste: "serveur_muet" }, fingerprint: ["administration", "serveur_muet", day] };
  const envelope = [{ event_id: id, sent_at: new Date().toISOString() }, { type: "event" }, event].map((part) => JSON.stringify(part)).join("\n");
  const response = await fetch(`https://${url.host}/api/${project}/envelope/`, {
    method: "POST",
    headers: { "content-type": "application/x-sentry-envelope", "x-sentry-auth": `Sentry sentry_version=7, sentry_client=relais/1.0, sentry_key=${url.username}` },
    body: `${envelope}\n`,
  });
  if (!response.ok) throw new Error(`Sentry a répondu ${response.status}`);
}

export async function passage(env, at) {
  if (!isPassageHour(at)) return "pas l'heure";
  const server = serverOrigin(env);
  if (server && (await serverAnswers(server))) return "le serveur répond";
  await tellSentry(env.SENTRY_DSN, server ? "Administration : le serveur ne répond pas" : "Administration : SERVER_URL manque chez Cloudflare");
  return "alerte envoyée";
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    // Sans laissez-passer, rien ne sort d'ici : ni la page, ni une demande. Une
    // adresse d'aperçu ou une porte débranchée par erreur ne montre donc rien.
    // Sa présence seule est regardée ici ; sa signature, par le serveur.
    const pass = request.headers.get(PASS);
    if (!pass) return answer(403, "Entrée fermée.");
    return pathname.startsWith("/api/") ? relay(request, env, pathname, pass) : page(request, env);
  },

  async scheduled(event, env, context) {
    context.waitUntil(passage(env, event.scheduledTime));
  },
};
