// « Données » : la fiche d'un membre et ses parties. Ni son e-mail, ni ses
// messages, ni sa date de naissance : le premier se demande à part, avec un
// code ; les autres ne se lisent pas d'ici.
import type { FastifyInstance } from "fastify";
import { formulasReady, readMemberFormula } from "../../formulas/formula.js";
import { countryName } from "../device.js";
import { rowOf } from "./lists.js";
import { readCosts, readLines, type Cursor, type FoundMember, type Line, type Member } from "./store.js";
import { facts, heading, note, rows, type Block, type PartName, type RestPart, type Row, type Screen } from "./view.js";
import * as say from "./words.js";

export const PAGE = 50;

export const TRYONS_LOCK = { title: "Voir ses essayages", button: "Voir ses essayages", note: "Cette lecture s’inscrit au journal.", motives: true };

/** Une ligne par membre : la recherche, « Ouvertes récemment ». */
export const memberRow = (member: FoundMember, now: number): Row => ({
  title: say.username(member.username),
  detail: member.suspended ? "Suspendu" : [member.display_name, `Membre depuis ${say.onDay(member.created_at, now)}`].filter(Boolean).join(". "),
  open: { to: "member", member: member.id },
});

const REST: readonly [string, readonly (readonly [RestPart | "trends", string])[]][] = [
  [
    "Avec les autres membres",
    [
      ["comments", "Commentaires"],
      ["likes", "J’aime"],
      ["tags", "Identifications et mentions"],
      ["followers", "Abonnés"],
      ["following", "Comptes suivis"],
      ["requests", "Demandes d’abonnement"],
      ["blocks", "Comptes bloqués"],
    ],
  ],
  [
    "Autour des pièces",
    [
      ["collections", "Collections d’Envies"],
      ["saved", "Publications enregistrées"],
      ["looks", "Pages look partagées"],
      ["trends", "Pièces qui plaisent"],
      ["stock", "« Plus disponible »"],
      ["confirmations", "« C’est bien cette pièce »"],
      ["clicks", "Clics vers une boutique partenaire"],
    ],
  ],
  [
    "Son compte",
    [
      ["notifications", "Notifications reçues"],
      ["settings", "Réglages"],
      ["devices", "Appareils"],
      ["exports", "Demandes d’export"],
      ["removed", "Photos retirées par la modération"],
    ],
  ],
];

const REST_TITLES = new Map(REST.flatMap(([, parts]) => parts.map(([part, title]) => [part as string, title])));
export const PART_TITLES: Readonly<Record<PartName, string>> = {
  searches: "Recherches",
  pieces: "Pièces trouvées",
  posts: "Publications",
  wishes: "Envies",
  purchases: "Achats",
  tryons: "Essayages",
  plan: "Abonnement et quotas",
  consents: "Accords donnés",
  reports: "Signalements",
  support: "Messages à l’équipe",
  costs: "Coûts",
  rest: "Tout le reste",
  ...(Object.fromEntries([...REST_TITLES].filter(([part]) => part !== "trends")) as Record<RestPart, string>),
};

const NOTES: Partial<Record<PartName, string>> = {
  tryons: "Aucune image ici : l’app ne garde ni la photo du membre, ni le résultat.",
  exports: "Le fichier s’ouvre dans son app, jamais d’ici.",
  devices: "L’adresse d’envoi d’un appareil ne s’affiche jamais.",
  consents: "La dernière réponse d’abord, avec la date du texte lu ce jour-là.",
};

/** La fiche. */
export function memberScreen(member: Member, now: number): Screen {
  const name = say.username(member.username);
  const open = (part: PartName) => ({ to: "part" as const, member: member.id, part });
  const activity = (part: PartName, tally: Member["searches"], none: string): Row =>
    tally.n > 0
      ? { title: PART_TITLES[part], detail: tally.title ?? (tally.at ? `La dernière ${say.onDay(tally.at, now)}` : ""), value: say.number(tally.n), open: open(part) }
      : { title: PART_TITLES[part], detail: none, soft: true };
  const age = member.tryon?.age ? ` (essayage : ${member.tryon.age === "adult" ? "majeur" : "mineur"})` : "";
  const received = member.reports_received;
  const made = member.reports_made;
  const reports = [received && say.count(received, "reçu"), made && say.count(made, "fait")].filter(Boolean).join(", ");
  const blocks: Block[] = [];
  if (member.suspended_at) {
    blocks.push(note("Il ne peut plus chercher, publier, commenter, suivre ni réagir."));
    if (member.suspension) {
      blocks.push({
        type: "actions",
        actions: [
          {
            button: "Lever la suspension",
            title: `Lever la suspension de ${name} ?`,
            effects: ["Ce membre retrouve son compte tout de suite.", "Ce que vous avez masqué reste masqué.", "L’app le prévient."],
            confirm: "Lever la suspension",
            call: { do: "undo", action: member.suspension },
          },
        ],
      });
    }
  }
  blocks.push(
    { type: "email", of: "member", ref: member.id },
    facts(
      ["Dernière visite", member.seen_on ? say.capital(say.onDay(`${member.seen_on}T12:00:00Z`, now)) : "Inconnue"],
      ["Pays", countryName(member.country) ?? "Inconnu"],
      ["Âge déclaré", `${say.declaredAge(member.age_version) ? `${say.declaredAge(member.age_version)} ou plus` : "Jamais déclaré"}${age}`],
      ["Langue", say.language(member.locale)],
      ["Compte", member.is_private ? "Privé" : "Public"],
      member.bio ? ["Bio", member.bio] : null,
      member.link_url ? ["Lien", member.link_url] : null
    ),
    heading("Son activité"),
    {
      type: "rows",
      rows: [
        activity("searches", member.searches, "Aucune"),
        activity("pieces", member.pieces, "Aucune"),
        activity("posts", member.posts, "Aucune"),
        activity("wishes", member.wishes, "Aucune"),
        activity("purchases", member.purchases, "Aucun"),
        member.tryons > 0 ? { title: "Essayages", detail: "Un code est demandé", open: open("tryons"), lock: TRYONS_LOCK } : { title: "Essayages", detail: "Aucun", soft: true },
      ],
    },
    heading("Son compte"),
    {
      type: "rows",
      rows: [
        { title: PART_TITLES.plan, detail: "Formule, compteurs, récompenses", open: open("plan") },
        member.consents > 0 ? { title: PART_TITLES.consents, detail: "Conditions, âge, essayage, statistiques", open: open("consents") } : { title: PART_TITLES.consents, detail: "Aucun", soft: true },
        reports ? { title: PART_TITLES.reports, detail: say.capital(reports), open: open("reports") } : { title: PART_TITLES.reports, detail: "Aucun", soft: true },
        member.support > 0 ? { title: PART_TITLES.support, detail: say.count(member.support, "conversation"), open: open("support") } : { title: PART_TITLES.support, detail: "Aucun", soft: true },
        { title: PART_TITLES.rest, detail: "Commentaires, abonnés, réglages, appareils…", open: open("rest") },
      ],
    }
  );
  return {
    title: name,
    detail: member.suspended_at ? `Suspendu ${say.onDay(member.suspended_at, now)}.` : `${member.display_name ? `${member.display_name}. ` : ""}Membre depuis ${say.onDay(member.created_at, now)}.`,
    alert: member.suspended_at !== null,
    portrait: member.avatar_url ? { url: member.avatar_url } : null,
    target: member.avatar_url ? { type: "user", ref: member.id } : null,
    blocks,
  };
}

function restBlocks(member: Member): Block[] {
  const empty: string[] = [];
  const blocks = REST.flatMap(([title, parts]): Block[] => {
    const list = parts.flatMap(([part, name]): Row[] => {
      if (part === "settings") return [{ title: name, open: { to: "part", member: member.id, part } }];
      const count = member.rest[part] ?? 0;
      if (count === 0) {
        empty.push(name);
        return [];
      }
      // Ce membre a dit oui à des tendances sans lien avec un compte : leur nombre, jamais leur contenu.
      if (part === "trends") return [{ title: name, detail: "Leur nombre seulement : ce membre a accepté des tendances sans son nom.", value: say.number(count) }];
      return [{ title: name, value: say.number(count), open: { to: "part", member: member.id, part } }];
    });
    return list.length > 0 ? [heading(title), { type: "rows", rows: list }] : [];
  });
  return empty.length > 0 ? [...blocks, note(`Rien pour : ${empty.join(", ")}.`)] : blocks;
}

const PRIVACY: Record<string, string> = { public: "Tout le monde", followers: "Ses abonnés", private: "Lui seul" };
const settingsBlock = ({ settings }: Member): Block =>
  facts(
    ["Ses publications, par défaut", PRIVACY[settings.default_privacy] ?? settings.default_privacy],
    ["Peut lui écrire", say.who(settings.messages_from)],
    ["Peut lui envoyer une pièce", say.who(settings.piece_sends_from)],
    ["Peut le mentionner", say.who(settings.mentions_from)],
    ["Se trouve dans la recherche", say.yes(settings.discoverable)],
    ["Ses amis voient ses Envies", say.yes(settings.wishes_shown)],
    ["Ses amis voient ses achats", say.yes(settings.vault_shown)],
    ["Alertes de prix", say.yes(settings.price_alerts)],
    ["Aide les autres membres", say.yes(settings.help_others)],
    ["Confirmations de lecture", say.yes(settings.read_receipts)]
  );

async function planBlocks(fastify: FastifyInstance, member: Member, now: number): Promise<Block[]> {
  const [periods, rewards, subscriptions, ready] = await Promise.all([
    readLines(fastify, "periods", { member: member.id, limit: 14 }),
    readLines(fastify, "rewards", { member: member.id, limit: PAGE }),
    readLines(fastify, "subscriptions", { member: member.id, limit: 5 }),
    formulasReady(fastify),
  ]);
  const formula = ready ? await readMemberFormula(fastify, member.id) : null;
  const current = formula ? periods.find((line) => Date.parse(line.at) === formula.periodStart.getTime()) : undefined;
  const used = (name: string) => Number(current?.data[name] ?? 0);
  const of = (name: string, quota: number) => `${say.number(used(name))} sur ${say.number(quota)}`;
  const past = periods.filter((line) => line !== current);
  const blocks: Block[] = [];
  if (formula) {
    blocks.push(
      facts(["Formule", say.formula(formula.formula)], ["Paiement", formula.paid ? "Chez Apple" : "Aucun"]),
      heading("Sa période en cours", `Jusqu’au ${say.day(formula.periodEnd.toISOString(), now)}`),
      facts(
        ["Recherches", of("searches", formula.searches) + (formula.searchesPerDay ? `, ${say.number(formula.searchesPerDay)} par jour` : "")],
        ["Appels payés", say.number(used("search_calls"))],
        ["Essais en photo", of("photos", formula.photos)],
        formula.videos > 0 ? ["Essais en vidéo", of("videos", formula.videos)] : null,
        formula.liveSeconds > 0 ? ["Miroir", `${say.duration(used("live_seconds"))} sur ${say.duration(formula.liveSeconds)}`] : null,
        ["Coût des essais", say.dollars(used("tryon_cost_usd"))]
      )
    );
  } else blocks.push(note("Les formules ne sont pas encore en service."));
  if (subscriptions.length > 0) blocks.push(heading("Ses abonnements"), { type: "rows", rows: subscriptions.map((line) => ({ ...rowOf("subscriptions", line, true, now), title: `Formule ${say.formula(String(line.data.formula))}`, value: "" })) });
  blocks.push(heading("Récompenses et essais offerts"), rows(rewards.map((line) => rowOf("rewards", line, true, now)), "Aucune récompense."));
  blocks.push(heading("Ses périodes passées", "Gardées 13 mois"), rows(past.map((line) => rowOf("periods", line, true, now)), "C’est sa première période."));
  return blocks;
}

/** Les accords : une ligne par texte, avec la dernière réponse ; `about` : toutes les réponses à un texte. */
async function consentBlocks(fastify: FastifyInstance, member: Member, about: string | undefined, now: number): Promise<Block[]> {
  const answers = new Map<string, Line[]>();
  for (const line of await readLines(fastify, "consents", { member: member.id, limit: 100 })) {
    const key = say.consentKey(line.title ?? "", typeof line.data.version === "string" ? line.data.version : null);
    answers.set(key, [...(answers.get(key) ?? []), line]);
  }
  if (about) return [heading("Ses réponses", "La dernière d’abord"), rows((answers.get(about) ?? []).map((line) => rowOf("consents", line, true, now)), "Jamais demandé.")];
  return [
    {
      type: "rows",
      rows: Object.entries(say.CONSENTS).map(([key, title]): Row => {
        const last = answers.get(key)?.[0];
        if (!last) return { title, detail: "Jamais demandé", soft: true };
        const row = rowOf("consents", last, true, now);
        return { title, detail: say.capital(say.onDay(last.at, now)), value: row.title, open: { to: "part", member: member.id, part: "consents", about: key } };
      }),
    },
    note("Touchez une ligne : toutes ses réponses, avec la date du texte lu ce jour-là."),
  ];
}

async function reportBlocks(fastify: FastifyInstance, member: Member, now: number): Promise<Block[]> {
  const [received, made, decisions] = await Promise.all((["reports_received", "reports_made", "decisions"] as const).map((list) => readLines(fastify, list, { member: member.id, limit: PAGE }).then((lines) => lines.map((line) => rowOf(list, line, true, now)))));
  return [
    heading("Reçus"),
    rows(received!, "Personne ne l’a signalé."),
    heading("Faits"),
    rows(made!, "Ce membre n’a rien signalé."),
    heading("Décisions prises"),
    rows(decisions!, "Aucune décision."),
  ];
}

async function costBlocks(fastify: FastifyInstance, member: Member, today: string): Promise<Block[]> {
  const last = new Date(Date.parse(`${today.slice(0, 7)}-01T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const months = await Promise.all([today, last].map((day) => readCosts(fastify, day)));
  return months.flatMap((costs, index): Block[] => {
    const own = costs.members.find((row) => row.user_id === member.id);
    const title = heading(index === 0 ? "Ce mois-ci" : "Mois dernier");
    if (!own) return [title, { type: "empty", text: "Hors des vingt membres qui consomment le plus." }];
    return [title, facts(["Recherches", say.number(own.searches)], ["Appels payés", say.number(own.calls)], ["Essais", [own.photos && say.count(own.photos, "photo"), own.videos && say.count(own.videos, "vidéo"), own.live_seconds && `miroir ${say.duration(own.live_seconds)}`].filter(Boolean).join(", ") || "Aucun"], ["Coût des essais", say.dollars(own.usd)])];
  });
}

/** Une partie de la fiche ; `next` : d'où part la page suivante. */
export async function partScreen(fastify: FastifyInstance, member: Member, part: PartName, options: { about?: string; before: Cursor | null; today: string }, now: number): Promise<{ screen: Screen; next: Cursor | null }> {
  const title = part === "consents" && options.about ? (say.CONSENTS[options.about] ?? PART_TITLES.consents) : PART_TITLES[part];
  const screen = (blocks: Block[]): Screen => ({ title, detail: say.username(member.username), blocks: NOTES[part] && !options.about ? [...blocks, note(NOTES[part])] : blocks });
  const alone = async (blocks: Block[] | Promise<Block[]>) => ({ screen: screen(await blocks), next: null });
  if (part === "rest") return alone(restBlocks(member));
  if (part === "settings") return alone([settingsBlock(member)]);
  if (part === "plan") return alone(planBlocks(fastify, member, now));
  if (part === "reports") return alone(reportBlocks(fastify, member, now));
  if (part === "consents") return { screen: { title, detail: say.username(member.username), blocks: await consentBlocks(fastify, member, options.about, now) }, next: null };
  if (part === "costs") return alone(costBlocks(fastify, member, options.today));
  const lines = await readLines(fastify, part, { member: member.id, before: options.before, limit: PAGE + 1 });
  const shown = lines.slice(0, PAGE);
  const last = shown.at(-1);
  const head: Block[] = part === "tryons" && !options.before ? [facts(["Âge", member.tryon?.age ? `${member.tryon.age === "adult" ? "Majeur" : "Mineur"}${member.tryon.age_at ? `, ${say.onDay(member.tryon.age_at, now)}` : ""}` : "Jamais demandé"]), heading("Ses essais")] : [];
  return { screen: screen([...head, rows(shown.map((line) => rowOf(part, line, true, now)), "Rien ici.")]), next: lines.length > PAGE && last ? { at: last.at, ref: last.ref } : null };
}
