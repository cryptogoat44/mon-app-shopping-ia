// Les alertes du site d'administration, par deux chemins qui ne partagent rien
// avec les e-mails des membres : un e-mail (Resend, réservé aux alertes) et une
// notification sur l'iPhone du fondateur (ADMIN_ALERT_PUSH_ENABLED). Sentry les
// reçoit en plus. « Confirmé » veut dire : accepté par le service, pas forcément
// lu. Si aucun des deux ne confirme, la session s'ouvre en lecture seule.
//
// Aucun e-mail ne contient de lien : un faux se reconnaît donc à son lien, et à
// l'absence du mot choisi (ADMIN_ALERT_WORD). Jamais un membre, un pseudo ni un texte.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { sendAdminPush } from "../push.js";
import { safeFetch } from "../safeFetch.js";
import { captureAlert } from "../sentry.js";
import { parisHourText } from "./clock.js";
import type { AdminConfig } from "./config.js";
import { countryName } from "./device.js";
import type { Anomaly } from "./identity.js";

export type AlertKind = "session_ouverte" | "cinq_codes" | "anomalie" | "arret_urgence" | "mode_absence" | "journal" | "installation";

export interface AdminAlert {
  kind: AlertKind;
  /** L'objet de l'e-mail et le texte de la notification, sans le mot choisi. */
  title: string;
  /** Le reste de l'e-mail, ligne par ligne. */
  lines: string[];
}

const RESEND_HOST = "api.resend.com";
/** Sans domaine déclaré, Resend n'écrit qu'à l'adresse de son propre compte :
 * c'est justement ce qu'il faut ici (à vérifier sur le vrai compte). */
const RESEND_FROM = "Administration <onboarding@resend.dev>";
const ALERT_TIMEOUT_MS = 5_000;
export const NO_LINK_LINE = "Cet e-mail ne contient aucun lien, comme tous les vrais.";

type AlertConfig = Pick<AdminConfig, "alertEmail" | "alertWord">;

/** Envoie un e-mail au fondateur. Vrai : accepté par Resend. Ne lève jamais. */
export async function sendAlertEmail(log: Pick<FastifyBaseLogger, "warn">, config: AlertConfig, subject: string, lines: readonly string[]): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const text = [`Votre mot : ${config.alertWord}`, "", ...lines, "", NO_LINK_LINE].join("\n");
  try {
    const response = await safeFetch(`https://${RESEND_HOST}/emails`, {
      allowedHosts: [RESEND_HOST],
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: RESEND_FROM, to: [config.alertEmail], subject: `${config.alertWord} · ${subject}`, text }),
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (!response.ok) log.warn({ status: response.status }, "Administration : e-mail d'alerte refusé");
    return response.ok;
  } catch {
    log.warn("Administration : e-mail d'alerte non envoyé");
    return false;
  }
}

/** Prévient par tous les chemins allumés. Vrai si l'e-mail OU la notification a
 * été accepté. Ne lève jamais. */
export async function sendAdminAlert(fastify: FastifyInstance, config: AlertConfig, alert: AdminAlert): Promise<boolean> {
  captureAlert(`Administration : ${alert.title}`, { alerte: "administration", geste: alert.kind }, ["administration", alert.kind, new Date().toISOString().slice(0, 10)]);
  const [email, push] = await Promise.all([
    sendAlertEmail(fastify.log, config, alert.title, alert.lines),
    sendAdminPush(fastify, fastify.log, `Administration : ${alert.title}`),
  ]);
  if (!email && !push) fastify.log.warn({ geste: alert.kind }, "Administration : aucune alerte confirmée");
  return email || push;
}

const NOT_YOU = "Ce n'était pas vous ? Sortez votre fiche rouge, la feuille imprimée dont l'adresse ferme tout.";

/** « Sur iPhone, Safari (France), à 18 h 22. » */
function whereAndWhen(device: string | null, country: string | null, now: number): string {
  const place = countryName(country);
  return `Appareil : ${device ?? "inconnu"}${place ? `, ${place}` : ""}. Heure : ${parisHourText(now)}, à Paris.`;
}

export function sessionAlert(device: string | null, country: string | null, replaced: boolean, now = Date.now()): AdminAlert {
  return {
    kind: "session_ouverte",
    title: "session ouverte",
    lines: [whereAndWhen(device, country, now), ...(replaced ? ["Une autre session était ouverte : elle vient de se fermer."] : []), NOT_YOU],
  };
}

export function fiveCodesAlert(device: string | null, country: string | null, now = Date.now()): AdminAlert {
  return {
    kind: "cinq_codes",
    title: "cinq codes refusés, tout est fermé 30 minutes",
    lines: [whereAndWhen(device, country, now), NOT_YOU],
  };
}

const ANOMALY_TEXT: Record<Anomaly, string> = {
  autre_compte: "Un autre compte que le vôtre a été présenté.",
  email_change: "L'e-mail du compte d'administration a changé.",
  generateur_inconnu: "Une application de codes inconnue est installée sur le compte d'administration.",
  compte_non_inscrit: "Le compte n'est plus dans la liste des administrateurs de la base.",
  mot_de_passe_change: "Le mot de passe du compte d'administration a changé.",
};

export function anomalyAlert(anomaly: Anomaly, now = Date.now()): AdminAlert {
  return {
    kind: "anomalie",
    title: "le compte a changé, le site est fermé",
    lines: [ANOMALY_TEXT[anomaly], `Heure : ${parisHourText(now)}, à Paris.`, "Si c'est vous, remettez les valeurs à jour chez Render (guide, « Changer de mot de passe »).", NOT_YOU],
  };
}

export function stopAlert(now = Date.now()): AdminAlert {
  return {
    kind: "arret_urgence",
    title: "arrêt d'urgence, tout est fermé",
    lines: [`Heure : ${parisHourText(now)}, à Paris.`, "Le site est fermé et le mode absence est allumé, jusqu'à ce que vous rouvriez le site dans Supabase.", "L'app continue pour les membres."],
  };
}

export function absenceAlert(until: string | null, now = Date.now()): AdminAlert {
  return {
    kind: "mode_absence",
    title: until ? "mode absence allumé" : "mode absence éteint",
    lines: [`Heure : ${parisHourText(now)}, à Paris.`, ...(until ? [`Jour de votre retour : ${until.split("-").reverse().join("/")}.`] : []), NOT_YOU],
  };
}

export function journalAlert(now = Date.now()): AdminAlert {
  return {
    kind: "journal",
    title: "il manque des lignes au journal",
    lines: [`Heure : ${parisHourText(now)}, à Paris.`, "Les numéros du journal ne se suivent plus. Rien ne devrait pouvoir l'effacer : demandez à Claude de regarder.", NOT_YOU],
  };
}

const INSTALL_TEXT = {
  generateur_ajoute: "Une application de codes vient d'être ajoutée au compte d'administration.",
  generateur_retire: "Une application de codes vient d'être retirée du compte d'administration.",
  mot_de_passe_change: "Le mot de passe du compte d'administration vient d'être changé.",
};

export function installAlert(what: keyof typeof INSTALL_TEXT, now = Date.now()): AdminAlert {
  return { kind: "installation", title: "le compte d'administration a été modifié", lines: [INSTALL_TEXT[what], `Heure : ${parisHourText(now)}, à Paris.`, NOT_YOU] };
}
