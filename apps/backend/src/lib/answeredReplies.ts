import type { FastifyInstance, FastifyReply } from "fastify";

// Un refus part toujours avec son message (31 décembre 2026).
//
// Environ 140 endroits des routes refusent ainsi : une fonction partagée
// (parseInput, ensureReady…) envoie la réponse, puis la route s'arrête par
// « return; ». Or une réponse passe d'abord par des étapes qui prennent du temps
// (langue du message, images d'essais, adresses des photos : app.ts). Fastify
// voyait la route finie sans rien rendre et sans réponse partie : il envoyait
// une réponse VIDE à sa place, avec le bon code. L'app perdait le message, et la
// vraie réponse, arrivée trop tard, était notée « Erreur non gérée » et signalée
// à Sentry comme une panne.
//
// Corrigé ici une fois pour toutes, plutôt que dans chaque route : quand la
// route finit sans rien rendre alors qu'elle a déjà répondu, elle rend `reply`,
// ce que Fastify demande dans ce cas (il attend alors que la réponse soit partie).

/** À poser AVANT tout autre « preSerialization » (il voit la réponse à
 * l'instant où elle est envoyée) et avant les routes. */
export function waitForAnsweredReplies(fastify: FastifyInstance): void {
  const answered = new WeakSet<FastifyReply>();

  // Sans attente (`done`) : noté pendant l'appel à `reply.send`, avant la suite de la route.
  fastify.addHook("preSerialization", (_request, reply, payload, done) => {
    answered.add(reply);
    done(null, payload);
  });

  fastify.addHook("onRoute", (route) => {
    const handler = route.handler;
    route.handler = function (request, reply) {
      const result: unknown = handler.call(this, request, reply);
      // Une route qui n'est pas asynchrone répond quand elle veut : Fastify l'attend déjà.
      if (!(result instanceof Promise)) return result;
      // Rien rendu et rien envoyé : comme avant, la réponse vide de Fastify, jamais une attente sans fin.
      return result.then((value: unknown) => (value === undefined && answered.has(reply) ? reply : value));
    };
  });
}
