// L'arrêt d'urgence : l'adresse imprimée sur la fiche rouge. Elle marche depuis
// n'importe quel téléphone, sans compte, sans porte et sans JavaScript, même si
// Cloudflare est en panne ou si le site est éteint. Elle ne sait que fermer.
//
// Le secret n'est nulle part : le serveur n'en connaît que l'empreinte
// (ADMIN_STOP_HASH). Une mauvaise adresse répond comme une adresse inconnue,
// sans toucher la base. Hors du filet commun des 300 appels : mille appels d'un
// robot n'empêchent pas la vraie adresse de fermer.
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { emergencyStop, isStopSecret } from "../lib/admin/stop.js";
import { stopHash } from "../lib/admin/config.js";
import { GENERIC_CLIENT_ERROR } from "../lib/messages.js";

/** L'arrêt lui-même, compté pour cette adresse seule. Au-delà, il a déjà eu lieu. */
const STOPS_PER_MINUTE = 20;
let recent: number[] = [];
let lastAnswer = "";

/** Tests seulement. */
export function resetStopCounter(): void {
  recent = [];
  lastAnswer = "";
}

const STYLE = `
:root{color-scheme:light dark;--fond:#fbfaf6;--encre:#0f0f0e;--gris:#5f5d57;--rouge:#a83225;--texte:#fff}
@media (prefers-color-scheme:dark){:root{--fond:#12110f;--encre:#f4efe2;--gris:#b0aca1;--rouge:#e98a7c;--texte:#1c0f0c}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;background:var(--fond);color:var(--encre);font:1.0625rem/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:32rem;margin:0 auto;padding:2rem 1.5rem}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 1rem}
p,ul{margin:0 0 1rem}
ul{padding-left:1.25rem}
.gris{color:var(--gris)}
button{width:100%;min-height:3.5rem;padding:.75rem 1rem;border:0;border-radius:2rem;background:var(--rouge);color:var(--texte);font:inherit;font-weight:600;cursor:pointer}
button:focus-visible{outline:3px solid var(--encre);outline-offset:3px}
`;
const CSP = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title}</title><style>${STYLE}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

const ASK = page(
  "Arrêt d'urgence",
  `<p>Un seul bouton, qui ne sait que fermer :</p><ul><li>le site d'administration et toutes ses sessions ;</li><li>tout contenu signalé se masquera dès le premier signalement, jusqu'à votre retour.</li></ul><p class="gris">L'app continue, les membres ne voient rien. Pour rouvrir, il faudra votre ordinateur.</p><form method="post"><button type="submit">Tout fermer</button></form>`
);
const DONE = page(
  "Tout est fermé",
  `<p>Le site d'administration est fermé, et toutes ses sessions aussi. Personne ne peut plus y entrer.</p><p>L'app continue. Jusqu'à votre retour, tout contenu signalé se masque dès le premier signalement.</p><p class="gris">Vous pouvez souffler. Pour rouvrir, suivez le guide, « Rouvrir après un arrêt », depuis votre ordinateur.</p>`
);
const FOR_NOW = page(
  "Fermé pour l'instant",
  `<p>Le site d'administration est fermé, mais la base de données ne répond pas : l'arrêt n'est pas encore enregistré. Le serveur réessaie tout seul.</p><p><strong>Revenez à cette adresse dans dix minutes et touchez encore « Tout fermer »</strong>, jusqu'à lire « Tout est fermé ».</p><form method="post"><button type="submit">Réessayer maintenant</button></form>`
);

function send(reply: FastifyReply, html: string) {
  return reply
    .header("Content-Type", "text/html; charset=utf-8")
    .header("Content-Security-Policy", CSP)
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff")
    .header("X-Frame-Options", "DENY")
    .header("X-Robots-Tag", "noindex, nofollow, noarchive")
    .send(html);
}

const unknown = (reply: FastifyReply) => reply.code(404).send({ error: "Not Found", message: GENERIC_CLIENT_ERROR, statusCode: 404 });
const goodSecret = (request: FastifyRequest) => stopHash() !== null && isStopSecret((request.params as { secret: string }).secret);

export default async function adminArretRoutes(fastify: FastifyInstance) {
  const config = { cors: false, skipDefaultRateLimit: true } as const;
  // Le bouton est un formulaire ordinaire, sans champ : son corps est ignoré.
  fastify.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 1_024 }, (_request, _body, done) => done(null, {}));

  // Ouvrir l'adresse ne ferme rien : l'aperçu d'un message ne doit rien déclencher.
  fastify.get("/arret/:secret", { config }, async (request, reply) => (goodSecret(request) ? send(reply, ASK) : unknown(reply)));

  fastify.post("/arret/:secret", { config }, async (request, reply) => {
    if (!goodSecret(request)) return unknown(reply);
    const now = Date.now();
    recent = recent.filter((at) => now - at < 60_000);
    if (recent.length >= STOPS_PER_MINUTE && lastAnswer) return send(reply, lastAnswer);
    recent.push(now);
    lastAnswer = (await emergencyStop(fastify, now)) === "closed" ? DONE : FOR_NOW;
    return send(reply, lastAnswer);
  });
}
