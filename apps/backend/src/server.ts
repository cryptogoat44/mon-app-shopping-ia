// Sentry d'abord (voir instrument.ts).
import "./instrument.js";
import { env } from "./env.js";
import { buildApp } from "./app.js";
import { startAdminDaily } from "./lib/admin/daily.js";
import { startAwin } from "./lib/affiliation/awin.js";
import { startModerationFiles } from "./lib/moderationFiles.js";
import { startNightPrices } from "./lib/nightPrices.js";
import { startRemovals } from "./lib/removals.js";
import { startSupport } from "./lib/support.js";
import { startUsageTrends } from "./lib/usageStats/night.js";
import { scheduleLeaseCleanup } from "./lib/wishAlertsSend.js";

const fastify = await buildApp();

fastify
  .listen({ port: env.PORT, host: "0.0.0.0" })
  .then((address) => {
    fastify.log.info(`Backend démarré sur ${address}`);
    // Alertes prix et stock (0041) : un arrêt brutal a pu laisser des
    // réservations ; un passage de ménage 16 minutes après le démarrage.
    scheduleLeaseCleanup(fastify);
    // Photos masquées ou retirées par la modération (0069) : ce qui n'a pas pu être rangé, remis ou effacé.
    startModerationFiles(fastify);
    // Demandes de retrait d'une image (0073) : rappels avant 48 h, puis effacement des coordonnées au bout d'un an.
    startRemovals(fastify);
    // « Nous écrire » (0078) : réponses de l'équipe à annoncer, puis effacement à 30 jours et à 12 mois.
    startSupport(fastify);
    // Vérification des prix la nuit (NIGHT_PRICE_CHECK_ENABLED, éteinte par défaut).
    startNightPrices(fastify);
    // Tendances des mois terminés (USAGE_STATS_ENABLED, éteinte par défaut).
    startUsageTrends(fastify);
    // Affiliation Awin (AFFILIATE_ENABLED, éteinte par défaut) : programmes et achats à récompenser.
    startAwin(fastify);
    // Site d'administration (ADMIN_SITE_ENABLED, éteint par défaut) : les deux passages du jour.
    startAdminDaily(fastify);
  })
  .catch((error) => {
    fastify.log.error(error);
    process.exit(1);
  });
