// Affiliation : Awin prévient d'un achat dès qu'il l'enregistre (décision du
// fondateur, 30 décembre 2026 : « prévenu tout de suite »). Awin appelle
// l'adresse qu'on lui donne :
//   https://<serveur>/api/affiliation/awin/<AWIN_NOTIFY_SECRET>
//
// Source : help.awin.com/apidocs/transaction-notifications (un POST JSON par
// achat, « near real-time »). ⚠️ À VÉRIFIER avec un vrai compte : la forme
// exacte du message, la réponse qu'Awin attend et ses nouveaux essais. Rien ici
// n'en dépend :
// - le contenu n'est JAMAIS lu : le message fait seulement relire les achats
//   chez Awin, avec notre clé (awinSales.ts, regroupé et limité). Un faux
//   message ne peut donc rien ajouter, ni bonus, ni pièce ;
// - un message perdu ne perd rien : les achats sont relus toutes les 10 minutes.
// Éteinte par défaut : sans AWIN_NOTIFY_SECRET, affiliation coupée ou mauvais
// secret, la même réponse qu'une adresse inconnue (404), avant même de recevoir
// le contenu. Le secret n'est jamais noté : le journal ne garde que la route
// déclarée (lib/logPrivacy.ts), et Sentry « :secret » (lib/sentry.ts).
import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { env } from "../env.js";
import { askForAwinSales } from "../lib/affiliation/awinSales.js";

const BODY_LIMIT = 256 * 1024;
const fingerprint = (value: string) => createHash("sha256").update(value).digest();

/** Comparés par leur empreinte, en temps constant : ni la longueur ni le début du secret ne se devinent. */
function isOurSecret(value: string): boolean {
  const { AFFILIATE_ENABLED: on, AWIN_NOTIFY_SECRET: secret } = env;
  return on && secret !== undefined && timingSafeEqual(fingerprint(value), fingerprint(secret));
}

export default async function awinNotificationsRoutes(fastify: FastifyInstance) {
  // Quel que soit le format annoncé, le contenu est reçu puis oublié.
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser("*", { parseAs: "buffer" }, (_request, _body, done) => done(null, undefined));

  fastify.post<{ Params: { secret: string } }>(
    "/api/affiliation/awin/:secret",
    {
      bodyLimit: BODY_LIMIT,
      onRequest: async (request, reply) => {
        if (!isOurSecret(request.params.secret)) return reply.callNotFound();
      },
    },
    async (_request, reply) => {
      askForAwinSales(fastify);
      return reply.header("Cache-Control", "no-store").send({ received: true });
    }
  );
}
