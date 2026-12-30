// Les deux passages du jour : l'e-mail de 8 h (« Ce qui vous attend »), celui de
// 19 h seulement si un délai finit avant le matin (signalement, retrait d'image), la purge du
// journal (12 mois) et sa vérification. La minuterie de Cloudflare réveille le
// serveur à ces heures (offre gratuite de Render) ; la base garantit un seul
// passage par jour, même après un redémarrage.
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { captureAlert } from "../sentry.js";
import { journalAlert, sendAdminAlert, sendAlertEmail } from "./alerts.js";
import { parisNow } from "./clock.js";
import { siteState } from "./config.js";
import { eveningLines, morningLines } from "./numbers.js";
import { checkJournal, claimDaily, purgeJournal, readNumbers } from "./store.js";

const TICK_MS = 5 * 60_000;
/** Peu après un réveil du serveur, sans attendre le premier battement. */
const FIRST_TICK_MS = 30_000;
/** Une panne de la base à 8 h : le passage a lieu plus tard dans la matinée. */
const WINDOWS = { matin: [8, 12], soir: [19, 23] } as const;

let timer: NodeJS.Timeout | null = null;
let running = false;

export function dailyWindow(now: number): keyof typeof WINDOWS | null {
  const { hour } = parisNow(now);
  return (Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]).find((name) => hour >= WINDOWS[name][0] && hour < WINDOWS[name][1]) ?? null;
}

export async function adminDailyTick(fastify: FastifyInstance, now = Date.now()): Promise<"done" | "nothing"> {
  const site = siteState(env, now);
  const window = dailyWindow(now);
  if (site.kind !== "on" || !window || running) return "nothing";
  running = true;
  try {
    // Lu AVANT de réserver le passage : base muette, il est réessayé.
    const numbers = await readNumbers(fastify, env.SERPAPI_RENEWAL_DAY);
    if (!(await claimDaily(fastify, window, parisNow(now).day))) return "nothing";
    const lines = window === "matin" ? morningLines(numbers, now) : eveningLines(numbers, now);
    if (lines && !(await sendAlertEmail(fastify.log, site.config, window === "matin" ? "ce qui vous attend" : "un délai finit bientôt", lines))) {
      captureAlert("Administration : e-mail du jour non envoyé", { alerte: "administration", geste: "email_du_jour" }, ["administration", "email_du_jour", parisNow(now).day]);
    }
    if (window === "matin") {
      await purgeJournal(fastify);
      if (!(await checkJournal(fastify)).complete) await sendAdminAlert(fastify, site.config, journalAlert(now));
    }
    return "done";
  } catch {
    fastify.log.warn("Administration : passage du jour impossible, réessayé dans cinq minutes");
    return "nothing";
  } finally {
    running = false;
  }
}

/** Démarre l'horloge (server.ts). Site éteint : rien. */
export function startAdminDaily(fastify: FastifyInstance): boolean {
  if (!env.ADMIN_SITE_ENABLED || timer) return false;
  setTimeout(() => void adminDailyTick(fastify), FIRST_TICK_MS).unref?.();
  timer = setInterval(() => void adminDailyTick(fastify), TICK_MS);
  timer.unref?.();
  return true;
}

/** Tests seulement. */
export function resetAdminDaily(): void {
  if (timer) clearInterval(timer);
  timer = null;
  running = false;
}
