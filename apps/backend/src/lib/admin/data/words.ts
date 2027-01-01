// « Données » : les codes de la base, dits en français. Un code que l'on ne
// connaît pas s'affiche tel quel : jamais une explication inventée.
import { NAMED_PIECE_CONSENT_VERSIONS, REPORT_REASONS } from "@monapp/shared-types";
import { parisHourText, parisNow } from "../clock.js";

const NUMBER = new Intl.NumberFormat("fr-FR");
export const number = (value: number): string => NUMBER.format(value);
export const count = (value: number, one: string, many = `${one}s`): string => `${number(value)} ${value > 1 ? many : one}`;

export function money(price: number | null | undefined, currency: string | null | undefined): string | null {
  if (price === null || price === undefined) return null;
  const digits = Number.isInteger(price) ? 0 : 2;
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: currency ?? "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(price);
  } catch {
    return `${number(price)} ${currency ?? ""}`.trim();
  }
}
/** Ce que coûtent les essais : en dollars, comme les factures. */
export const dollars = (value: number): string => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: value === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(value)} $`;

// ---- Les dates, toujours à l'heure de Paris ----

const inParis = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...options });
const LONG = inParis({ day: "numeric", month: "long", year: "numeric" });
const THIS_YEAR = inParis({ day: "numeric", month: "long" });
const SHORT = inParis({ day: "numeric", month: "short" });
const SHORT_OLD = inParis({ month: "short", year: "numeric" });
const MONTH = inParis({ month: "long", year: "numeric" });
const first = (text: string) => text.replace(/^1 /, "1er ");
const dayKey = (at: string | number | Date) => parisNow(new Date(at)).day;
const sameYear = (at: string, now: number) => dayKey(at).slice(0, 4) === dayKey(now).slice(0, 4);

/** « 3 février », et l'année si ce n'est pas celle-ci. */
export const day = (at: string, now: number): string => first((sameYear(at, now) ? THIS_YEAR : LONG).format(new Date(at)));
export const fullDay = (at: string): string => first(LONG.format(new Date(at)));
export const month = (at: Date): string => MONTH.format(at);

function near(at: string, now: number): "aujourd’hui" | "hier" | null {
  const key = dayKey(at);
  return key === dayKey(now) ? "aujourd’hui" : key === dayKey(now - 86_400_000) ? "hier" : null;
}
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** « Hier, 18 h 05 » ; « 3 février, 18 h 05 ». */
export const moment = (at: string, now: number): string => `${capital(near(at, now) ?? day(at, now))}, ${parisHourText(new Date(at))}`;
/** « hier » ; « le 3 février » : dans une phrase. */
export const onDay = (at: string, now: number): string => near(at, now) ?? `le ${day(at, now)}`;
const SIX_MONTHS_MS = 180 * 86_400_000;
/** Au bout d'une ligne : « 18 h 05 », « hier », « 3 févr. » ; au-delà de six mois, « févr. 2026 ». */
export const short = (at: string, now: number): string => {
  const close = near(at, now);
  return close === "aujourd’hui" ? parisHourText(new Date(at)) : (close ?? (now - Date.parse(at) < SIX_MONTHS_MS ? first(SHORT.format(new Date(at))) : SHORT_OLD.format(new Date(at))));
};

/** Ce qui reste avant une échéance : [phrase, dépassée]. */
export function left(due: number, now: number): [string, boolean] {
  const hours = (due - now) / 3_600_000;
  return hours >= 0 ? [`reste ${Math.floor(hours)} h`, false] : [`en retard de ${Math.ceil(-hours)} h`, true];
}

// ---- Les mots ----

const word = (words: Readonly<Record<string, string>>, code: string | null | undefined, missing = "Inconnu"): string => (code ? (words[code] ?? code) : missing);

export const username = (name: string | null | undefined): string => name ?? "Sans pseudo";

const PLATFORMS = { tiktok: "Vidéo TikTok", instagram: "Publication Instagram", photo: "Photo", text: "Texte", other: "Autre lien" };
export const platform = (code: string) => word(PLATFORMS, code);

const NOTHING = { nothing_buyable: "Rien à acheter", empty_lens: "Rien trouvé sur l’image", empty_text: "Rien trouvé avec ces mots" };
/** Ce qu'a donné une recherche. */
export function outcome(search: { status: string; outcome: string | null; kept: number | null; erased: boolean }): string {
  if (search.erased) return "Effacée par le membre";
  if (search.outcome === "failure" || search.status === "failed") return "Panne";
  if (search.outcome === "found") return search.kept ? count(search.kept, "pièce trouvée", "pièces trouvées") : "Pièces trouvées";
  if (!search.outcome) return search.status === "completed" ? "Terminée" : "En cours";
  return word(NOTHING, search.outcome);
}
const FAILURES = {
  timeout: "Google n’a pas répondu à temps",
  serpapi_error: "Erreur chez SerpApi",
  provider_error: "Erreur chez SerpApi",
  provider_refused: "SerpApi a refusé la demande",
  unreadable_response: "Réponse illisible",
  save_failed: "Résultats impossibles à enregistrer",
  interrupted: "Interrompue par un redémarrage du serveur",
};
export const failure = (code: string | null) => word(FAILURES, code, "Cause non notée");

const FEEDBACK = {
  image_title_mismatch: "L’image et le titre ne vont pas ensemble",
  wrong_item: "Ce n’est pas la pièce cherchée",
  not_for_sale: "Impossible à acheter",
  wrong_price: "Prix faux ou absent",
  duplicate: "Doublon d’une autre pièce",
};
export const feedback = (code: string) => word(FEEDBACK, code);
const ORIGINS = { lens: "Ressemblance avec l’image", shopping: "Comparateur de prix", words: "Mots de la recherche" };
export const origin = (code: string | null) => word(ORIGINS, code, "Ressemblance avec l’image");

/** Qui voit une publication. */
export function audience(privacy: string, accountPrivate: boolean): string {
  if (privacy === "private") return "Personne d’autre";
  return privacy === "followers" || accountPrivate ? "Ses abonnés" : "Tout le monde";
}

const PURCHASES = { verified: "Vérifié", reported: "Signalé par la boutique", to_confirm: "À confirmer", returned: "Rendu", manual: "Ajouté à la main" };
export const purchase = (code: string) => word(PURCHASES, code);

const FORMULAS = { gratuit: "Gratuite", video: "Vidéo", miroir: "Miroir" };
export const formula = (code: string) => word(FORMULAS, code);

/** Ce qui suit la période payée. */
export function renewal(subscription: { ends_at: string; will_renew: boolean | null; renews_as: string | null; revoked_at: string | null; formula: string }, now: number): string {
  if (subscription.revoked_at) return `Remboursé ${onDay(subscription.revoked_at, now)}`;
  if (Date.parse(subscription.ends_at) <= now) return `Fini ${onDay(subscription.ends_at, now)}`;
  if (subscription.will_renew === false) return `S’arrête ${onDay(subscription.ends_at, now)}`;
  if (subscription.renews_as && subscription.renews_as !== subscription.formula) return `Passe en ${formula(subscription.renews_as)} ${onDay(subscription.ends_at, now)}`;
  return subscription.will_renew ? `Se renouvelle ${onDay(subscription.ends_at, now)}` : `Payé jusqu’au ${day(subscription.ends_at, now)}`;
}

const TARGETS = { user: "Profil", post: "Publication", comment: "Commentaire", piece: "Pièce envoyée", message: "Message privé", collection: "Collection" };
export const target = (code: string) => word(TARGETS, code);
/** « Publication de lea » ; « Pièce envoyée par lea ». */
export const targetOf = (code: string, name: string | null) => (name ? `${target(code)} ${code === "piece" ? "par" : "de"} ${name}` : `${target(code)} : contenu disparu`);
const REASONS: Record<(typeof REPORT_REASONS)[number] | "image_rights", string> = { spam: "Spam", inappropriate: "Contenu inapproprié", harassment: "Harcèlement", other: "Autre", image_rights: "Droits sur l’image" };
export const reason = (code: string | null) => word(REASONS, code, "Sans motif");

/** Ce qui se masque : comment le dire, et s'il est féminin. */
export const HIDEABLE: Readonly<Record<string, [the: string, feminine: boolean]>> = {
  post: ["la publication", true],
  comment: ["le commentaire", false],
  message: ["le message", false],
  piece: ["la pièce", true],
  collection: ["la collection", true],
};
/** Une décision, pour qui la relit : « Publication masquée ». */
export function decision(action: string, type: string): string {
  const e = HIDEABLE[type]?.[1] ? "e" : "";
  const words: Record<string, string> = {
    dismiss: "Rien à reprocher",
    hide: `${target(type)} masqué${e}`,
    restore: `${target(type)} remontré${e}`,
    suspend: "Compte suspendu",
    unsuspend: "Suspension levée",
    remove_image: "Image retirée",
    remove_bio: "Bio retirée",
    remove_avatar: "Photo de profil retirée",
  };
  return word(words, action);
}

const TRYON_PROBLEMS = { inappropriate: "Image déplacée", wrong_piece: "Ce n’est pas la bonne pièce", poor_quality: "Mauvaise qualité", other: "Autre" };
export const tryonProblem = (code: string) => word(TRYON_PROBLEMS, code);
const TRYON_MODES = { photo: "Essayage en photo", video: "Essayage en vidéo", direct: "Miroir en direct" };
export const tryonMode = (code: string) => word(TRYON_MODES, code);
const TRYON_STATES = { pending: "En cours", succeeded: "Réussi", failed: "Raté" };
export const tryonState = (code: string) => word(TRYON_STATES, code);

const REMOVALS = { intimate: "Image intime", pictured: "Une personne sur la photo", copyright: "Droit d’auteur" };
export const removalKind = (code: string) => word(REMOVALS, code);
const REMOVAL_STATES = { open: "À traiter", removed: "Photo retirée", refused: "Demande refusée" };
export const removalState = (code: string) => word(REMOVAL_STATES, code);

/** Les accords, dans l'ordre de la fiche. Les deux usages de l'IA partagent un
 * type dans la base : la version du texte les distingue (consentKey). */
export const CONSENTS: Readonly<Record<string, string>> = {
  terms: "Conditions d’utilisation",
  privacy_policy: "Politique de confidentialité",
  age_declaration: "Âge minimum",
  analytics: "Statistiques d’usage",
  piece_trends: "Pièces qui plaisent",
  affiliate_links: "Liens affiliés",
  named_piece: "Préciser la pièce avec l’IA",
  analyse_video_ia: "Analyse des vidéos par l’IA",
  tryon_photo: "Photo d’essayage",
  tryon_live: "Vidéo et miroir",
  marketing_email: "E-mails d’information",
};
export const consentKey = (type: string, version: string | null): string => (type === "analyse_video_ia" && version !== null && NAMED_PIECE_CONSENT_VERSIONS.includes(version) ? "named_piece" : type);
/** « Accepté », « Refusé », « Retiré » ; pour l'âge, celui que le membre a certifié. */
export function consentAnswer(row: { type: string; choice: string | null; revoked_at: string | null; version: string | null }): string {
  if (row.choice === "withdrawn" || row.revoked_at) return "Retiré";
  if (row.choice === "refused") return "Refusé";
  const age = row.type === "age_declaration" ? declaredAge(row.version) : null;
  return age ? `${age}, certifié` : "Accepté";
}
/** « 15 ans » : l'âge que nomme la version du texte. */
export const declaredAge = (version: string | null): string | null => (/^(\d{2})-ans/.exec(version ?? "")?.[1] ? `${version!.slice(0, 2)} ans` : null);
/** « Texte du 30 décembre 2026 ». */
export function textOf(version: string | null): string {
  const date = /\d{4}-\d{2}-\d{2}/.exec(version ?? "")?.[0];
  return date ? `Texte du ${fullDay(`${date}T12:00:00Z`)}.` : version ? `Texte ${version}.` : "";
}

const TOPICS = { problem: "Un problème", wrong_result: "Un résultat faux", subscription: "Mon abonnement", decision: "Une décision sur mon compte", data: "Mes données", idea: "Une idée" };
export const topic = (code: string) => word(TOPICS, code);
const TALKS = { waiting: "À répondre", answered: "Répondu", closed: "Terminé" };
export const talkState = (code: string) => word(TALKS, code);

const WHO = { everyone: "Tout le monde", following: "Les comptes qu’il suit", nobody: "Personne" };
export const who = (code: string) => word(WHO, code);
export const yes = (value: boolean) => (value ? "Oui" : "Non");

const NOTIFICATIONS = {
  follow: "Nouvel abonné",
  like: "J’aime",
  comment: "Commentaire",
  moderation: "Décision de modération",
  report_handled: "Signalement traité",
  piece_received: "Pièce reçue",
  follow_request: "Demande d’abonnement",
  follow_accepted: "Demande acceptée",
  reply: "Réponse à un commentaire",
  mention: "Mention",
  tag: "Identification",
};
export const notification = (code: string) => word(NOTIFICATIONS, code);
const EXPORTS = { requested: "Demandé", processing: "En préparation", ready: "Prêt", failed: "Raté" };
export const exportState = (code: string) => word(EXPORTS, code);
const CONTEXTS = { result: "Depuis les résultats", similar: "Depuis les pièces proches", vault: "Depuis ses achats", wishlist: "Depuis ses Envies", post: "Depuis une publication", price_alert: "Depuis une alerte de prix", received: "Depuis une pièce reçue" };
export const clickContext = (code: string | null) => word(CONTEXTS, code, "");
const STOCKS = { in_stock: "En stock", sold_out: "Épuisée", unknown: "Inconnu" };
export const stock = (code: string) => word(STOCKS, code);

const LANGUAGES: Record<string, string> = { fr: "Français", en: "Anglais" };
export const language = (code: string | null) => word(LANGUAGES, code, "Inconnue");
/** « 2 min 05 s » */
export const duration = (seconds: number): string => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${String(seconds % 60).padStart(2, "0")} s` : ""}`);
