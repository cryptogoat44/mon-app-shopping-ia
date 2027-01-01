// « Données » : une ligne de la base devient une ligne de l'écran. `own` : la
// liste d'un seul membre, où son nom n'a pas à se répéter.
import { REPORT_PROMISE_HOURS } from "../numbers.js";
import type { Costs, Line, Listed } from "./store.js";
import { facts, heading, LISTS, note, rows, type Block, type ListName, type Lock, type ObjectKind, type Row, type Target } from "./view.js";
import * as say from "./words.js";

export const TRYON_LOCK: Lock = { title: "Voir l’essayage signalé", button: "Voir l’essayage", note: "Un seul essayage, celui que ce membre a signalé.", motives: false };

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const amount = (value: unknown): number | null => (value === null || value === undefined || Number.isNaN(Number(value)) ? null : Number(value));
const image = (value: unknown) => (text(value) ? { url: text(value)! } : null);
const object = (kind: ObjectKind, ref: string): Target => ({ to: "object", kind, ref });
const sentence = (...parts: (string | null | false | undefined | 0)[]): string => parts.filter(Boolean).join(". ");

/** Ce qu'il reste pour répondre à un signalement. */
export const reportLeft = (firstAt: string, now: number): [string, boolean] => say.left(Date.parse(firstAt) + REPORT_PROMISE_HOURS * 3_600_000, now);

type ToRow = (line: Line, own: boolean, now: number) => Row;

const whoOf = (line: Line) => say.username(text(line.data.on));

const ROWS: Record<Listed, ToRow> = {
  searches: (line, own, now) => {
    const result = say.outcome({ status: String(line.data.status), outcome: text(line.data.outcome), kept: amount(line.data.kept), erased: line.data.erased === true });
    const source = say.platform(String(line.data.platform));
    return { title: own ? source : say.username(line.username), detail: own ? result : sentence(source, result), value: say.short(line.at, now), open: object("search", line.ref) };
  },
  pieces: (line) => ({
    title: line.title ?? "Sans nom",
    detail: sentence(text(line.data.shop) ?? "Boutique inconnue", text(line.data.wrong) && `« ${say.feedback(String(line.data.wrong))} »`),
    value: say.money(amount(line.data.price), text(line.data.currency)) ?? "Sans prix",
    image: image(line.data.image),
    open: object("piece", line.ref),
  }),
  posts: (line, own, now) => {
    const secret = line.data.privacy === "private";
    return {
      title: secret ? "Visible de ce membre seul" : (line.title ?? "Sans légende"),
      detail: sentence(!own && say.username(line.username), line.data.hidden === true && "Masquée") || say.audience(String(line.data.privacy), false),
      value: say.short(line.at, now),
      image: image(line.data.image),
      open: object("post", line.ref),
    };
  },
  wishes: (line, own) => ({
    title: line.title ?? "Sans nom",
    detail: sentence(!own && say.username(line.username), line.data.sold_out === true ? "Épuisée" : line.data.alert === true && "Alerte de prix"),
    value: say.money(amount(line.data.price), text(line.data.currency)) ?? "Sans prix",
    image: image(line.data.image),
    open: object("wish", line.ref),
  }),
  purchases: (line, own, now) => ({
    title: line.title ?? "Pièce inconnue",
    detail: sentence(!own && say.username(line.username), say.purchase(String(line.data.state))),
    value: say.short(line.at, now),
    image: image(line.data.image),
    open: object("purchase", line.ref),
  }),
  subscriptions: (line, _own, now) => ({
    title: say.username(line.username),
    detail: say.renewal(
      { formula: String(line.data.formula), ends_at: String(line.data.ends_at), will_renew: line.data.will_renew === null ? null : line.data.will_renew === true, renews_as: text(line.data.renews_as), revoked_at: text(line.data.revoked_at) },
      now
    ),
    value: say.formula(String(line.data.formula)),
    open: object("subscription", line.ref),
  }),
  reports: (line, _own, now) => {
    const open = line.data.handled_at === null;
    const [left] = reportLeft(String(line.data.first_at), now);
    return {
      title: say.targetOf(line.title ?? "", line.username),
      detail: open ? `${say.reason(text(line.data.reason))}. ${say.count(amount(line.data.people) ?? 1, "personne")}` : say.decision(text(line.data.decision) ?? "dismiss", line.title ?? ""),
      value: open ? left : say.short(line.at, now),
      late: open,
      open: object("report", line.ref),
    };
  },
  removals: (line, _own, now) => {
    const open = line.data.state === "open";
    return {
      title: say.removalKind(String(line.data.kind)),
      detail: text(line.data.location) ?? `Demande ${line.title ?? ""}`,
      value: open ? say.left(Date.parse(String(line.data.due_at)), now)[0] : say.removalState(String(line.data.state)),
      late: open,
      open: object("removal", line.ref),
    };
  },
  tryon_reports: (line, _own, now) => ({ title: say.username(line.username), detail: "Essayage signalé. Un code est demandé.", value: say.short(line.at, now), open: object("tryon_report", line.ref), lock: TRYON_LOCK }),

  // ---- La fiche d'un membre, partie par partie ----
  periods: (line, _own, now) => ({
    title: `${say.capital(say.day(line.at, now))}. ${say.formula(String(line.data.formula))}`,
    detail: [say.count(amount(line.data.searches) ?? 0, "recherche"), amount(line.data.photos) && say.count(amount(line.data.photos)!, "photo"), amount(line.data.videos) && say.count(amount(line.data.videos)!, "vidéo"), amount(line.data.live_seconds) && `miroir ${say.duration(amount(line.data.live_seconds)!)}`]
      .filter(Boolean)
      .join(", "),
    value: amount(line.data.tryon_cost_usd) ? say.dollars(amount(line.data.tryon_cost_usd)!) : "",
  }),
  rewards: (line, _own, now) =>
    line.title === "purchase"
      ? { title: "Récompense d’un achat", detail: `${say.count(amount(line.data.searches) ?? 0, "recherche")}, ${say.count(amount(line.data.photos) ?? 0, "photo")}`, value: say.short(line.at, now) }
      : { title: "Essais offerts", detail: `${number(line.data.remaining)} sur ${number(line.data.quantity)} encore là${text(line.data.expires_at) ? `, jusqu’au ${say.day(String(line.data.expires_at), now)}` : ""}`, value: say.short(line.at, now) },
  consents: (line, _own, now) => ({
    title: say.consentAnswer({ type: line.title ?? "", choice: text(line.data.choice), revoked_at: text(line.data.revoked_at), version: text(line.data.version) }),
    detail: `${say.capital(say.onDay(line.at, now))}. ${say.textOf(text(line.data.version))}`.trim(),
  }),
  reports_received: (line, _own, now) => ({
    title: say.target(line.title ?? ""),
    detail: say.reason(text(line.data.reason)),
    value: line.data.handled_at === null ? "À traiter" : say.short(line.at, now),
    late: line.data.handled_at === null,
    open: object("report", line.ref),
  }),
  reports_made: (line, _own, now) => ({
    title: say.target(line.title ?? ""),
    detail: say.reason(text(line.data.reason)),
    value: line.data.handled_at === null ? "À traiter" : say.short(line.at, now),
    late: line.data.handled_at === null,
    open: object("report", line.ref),
  }),
  decisions: (line, _own, now) => ({
    title: say.decision(line.title ?? "", String(line.data.target_type)),
    detail: sentence(text(line.data.reason) && say.reason(text(line.data.reason)), line.data.automatic === true && "Par l’app, en attendant votre décision"),
    value: say.short(line.at, now),
  }),
  support: (line, _own, now) => ({ title: say.topic(line.title ?? ""), detail: say.talkState(String(line.data.state)), value: say.short(line.at, now), open: { to: "talk", number: Number(line.ref) } }),
  tryons: (line, _own, now) => ({
    title: say.tryonMode(String(line.data.mode)),
    detail: sentence(say.tryonState(String(line.data.status)), amount(line.data.seconds) && say.duration(amount(line.data.seconds)!), line.data.offered === true && "Offert", amount(line.data.cost) && say.dollars(amount(line.data.cost)!)),
    value: say.short(line.at, now),
  }),
  comments: (line, _own, now) => ({ title: line.title ?? "Sous une publication visible de son auteur seul", detail: sentence(line.data.own === true ? "Sous sa publication" : `Sous une publication de ${whoOf(line)}`, line.data.hidden === true && "Masqué"), value: say.short(line.at, now) }),
  likes: (line, _own, now) => ({ title: line.data.what === "post" ? "Une publication" : "Un commentaire", detail: `De ${whoOf(line)}`, value: say.short(line.at, now) }),
  tags: (line, _own, now) => ({ title: line.data.what === "tag" ? "Identifié sur une publication" : "Mentionné dans un commentaire", detail: `Par ${whoOf(line)}`, value: say.short(line.at, now) }),
  followers: (line, _own, now) => ({ title: whoOf(line), value: say.short(line.at, now), open: { to: "member", member: line.ref } }),
  following: (line, _own, now) => ({ title: whoOf(line), value: say.short(line.at, now), open: { to: "member", member: line.ref } }),
  requests: (line, _own, now) => ({ title: whoOf(line), value: say.short(line.at, now), open: { to: "member", member: line.ref } }),
  blocks: (line, _own, now) => ({ title: whoOf(line), value: say.short(line.at, now), open: { to: "member", member: line.ref } }),
  collections: (line, _own, now) => ({
    title: line.title ?? "Sans nom",
    detail: sentence(say.count(amount(line.data.items) ?? 0, "Envie"), line.data.visibility === "friends" ? "Visible de ses amis" : "Visible de ce membre seul", line.data.hidden === true && "Masquée"),
    value: say.short(line.at, now),
  }),
  saved: (line, _own, now) => ({ title: `Une publication de ${whoOf(line)}`, value: say.short(line.at, now) }),
  looks: (line, _own, now) => ({ title: line.title ?? "Une pièce", detail: text(line.data.expires_at) ? `Page ouverte jusqu’au ${say.day(String(line.data.expires_at), now)}` : "", value: say.short(line.at, now) }),
  stock: (line, _own, now) => ({ title: "A signalé une pièce « plus disponible »", detail: line.data.helps === true ? "Sert aux autres membres" : "Pour ce membre seul", value: say.short(line.at, now) }),
  confirmations: (line, _own, now) => ({ title: "A confirmé une pièce", detail: text(line.data.platform) ? say.platform(String(line.data.platform)) : "", value: say.short(line.at, now) }),
  clicks: (line, _own, now) => ({ title: line.title ?? "Une pièce", detail: sentence(text(line.data.shop), say.clickContext(text(line.data.context))), value: say.short(line.at, now) }),
  notifications: (line, _own, now) => ({ title: say.notification(line.title ?? ""), detail: sentence(text(line.data.on) && `De ${whoOf(line)}`, line.data.read === true ? "Lue" : "Pas encore lue"), value: say.short(line.at, now) }),
  devices: (line, _own, now) => ({ title: line.title === "ios" ? "iPhone" : say.capital(line.title ?? "Appareil"), detail: sentence(`Depuis ${say.onDay(String(line.data.since), now)}`, line.data.error === true && "La dernière notification n’est pas arrivée"), value: say.short(line.at, now) }),
  exports: (line, _own, now) => ({ title: say.exportState(line.title ?? ""), detail: text(line.data.completed_at) ? `Prêt ${say.onDay(String(line.data.completed_at), now)}` : "", value: say.short(line.at, now) }),
  removed: (line, _own, now) => ({ title: line.title === "removed" ? "Retirée" : "Masquée", detail: text(line.data.purge_after) ? `Effacée ${say.onDay(String(line.data.purge_after), now)}` : "Gardée hors de l’app", value: say.short(line.at, now) }),
};

function number(value: unknown): string {
  return say.number(amount(value) ?? 0);
}

export const rowOf = (list: Listed, line: Line, own: boolean, now: number): Row => ROWS[list](line, own, now);

/** Une liste de toute l'app : son nom, le champ qui la trie, ses filtres, ce qu'elle dit quand elle est vide. */
export interface ListView {
  name: ListName;
  title: string;
  search: string;
  filters: { key: string; label: string }[];
}
type Labels<Name extends ListName> = Record<(typeof LISTS)[Name][number], string>;
const VIEWS: { [Name in ListName]: { title: string; search: string; empty: string; filters: Labels<Name> } } = {
  searches: { title: "Recherches", search: "Chercher un pseudo", empty: "Aucune recherche ici.", filters: { all: "Toutes", found: "Trouvées", nothing: "Rien", failed: "Pannes" } },
  pieces: { title: "Pièces trouvées", search: "Chercher une pièce, une boutique", empty: "Aucune pièce ici.", filters: { all: "Toutes", wrong: "Jugées fausses", no_price: "Sans prix" } },
  posts: { title: "Publications", search: "Chercher un pseudo, un mot", empty: "Aucune publication ici.", filters: { all: "Toutes", public: "Publiques", not_public: "Pas publiques", hidden: "Masquées" } },
  wishes: { title: "Envies", search: "Chercher une pièce, un pseudo", empty: "Aucune Envie ici.", filters: { all: "Toutes", alert: "Avec alerte", sold_out: "Épuisées" } },
  purchases: { title: "Achats", search: "Chercher une pièce, un pseudo", empty: "Aucun achat ici.", filters: { all: "Tous", verified: "Vérifiés", to_confirm: "À confirmer", returned: "Rendus" } },
  reports: { title: "Signalements", search: "Chercher un pseudo", empty: "Rien à traiter.", filters: { open: "À traiter", handled: "Traités", removals: "Retraits", tryons: "Essayages" } },
  subscriptions: { title: "Abonnements", search: "Chercher un pseudo", empty: "Aucun abonnement ici.", filters: { current: "En cours", ending: "Bientôt finis", refunded: "Remboursés" } },
  costs: { title: "Coûts", search: "", empty: "Rien ce mois-là.", filters: { this: "Ce mois-ci", last: "Mois dernier" } },
};

export const LIST_VIEWS: readonly ListView[] = (Object.keys(LISTS) as ListName[]).map((name) => ({
  name,
  title: VIEWS[name].title,
  search: VIEWS[name].search,
  filters: LISTS[name].map((key) => ({ key, label: (VIEWS[name].filters as Record<string, string>)[key]! })),
}));

/** Ce que la base lit pour ce filtre : trois listes se partagent « Signalements ». */
export function listOf(name: Exclude<ListName, "costs">, filter: string): { list: Listed; filter: string } {
  if (name === "reports" && filter === "removals") return { list: "removals", filter: "all" };
  if (name === "reports" && filter === "tryons") return { list: "tryon_reports", filter: "all" };
  return { list: name, filter };
}

export function emptyText(name: ListName, filter: string): string {
  if (name !== "reports" || filter === "open") return VIEWS[name].empty;
  return filter === "handled" ? "Aucune décision pour l’instant." : filter === "removals" ? "Aucune demande de retrait." : "Aucun essayage signalé.";
}

/** « Coûts » : un mois, par service, puis les membres qui consomment le plus. */
export function costBlocks(costs: Costs): Block[] {
  return [
    heading("Par service"),
    facts(
      ["Recherches", say.number(costs.searches)],
      ["Appels payés à SerpApi", say.number(costs.calls)],
      ["Essais en photo", say.number(costs.photos)],
      ["Essais en vidéo", say.number(costs.videos)],
      ["Miroir", say.duration(costs.live_seconds)],
      ["Coût des essais", say.dollars(costs.tryon_usd)]
    ),
    heading("Par membre", "Le plus d’appels d’abord"),
    rows(
      costs.members.map((member) => ({
        title: say.username(member.username),
        detail: [say.count(member.searches, "recherche"), member.usd > 0 && `${say.dollars(member.usd)} d’essais`].filter(Boolean).join(", "),
        value: say.count(member.calls, "appel"),
        open: { to: "part", member: member.user_id, part: "costs" },
      })),
      "Aucun membre ce mois-là."
    ),
    note("L’abonnement à SerpApi se paie au mois, quel que soit le nombre d’appels. Le coût de l’IA n’a pas de total ici."),
  ];
}
