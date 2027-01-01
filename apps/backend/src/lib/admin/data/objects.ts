// « Données » : une chose ouverte. Ce qui est fermé par un code (`shut`) ne
// montre que son enveloppe : qui, quand, et le bouton pour lire.
import type { FastifyInstance } from "fastify";
import { reportLeft, TRYON_LOCK } from "./lists.js";
import { readObject, type ObjectOf } from "./store.js";
import { facts, heading, note, type Action, type Block, type Lock, type ObjectKind, type Row, type Screen } from "./view.js";
import * as say from "./words.js";

const POST_LOCK: Lock = { title: "Voir cette publication", button: "Voir la publication", note: "Cette lecture s’inscrit au journal.", motives: true };
const MESSAGE_LOCK: Lock = { title: "Lire le message signalé", button: "Lire ce message", note: "Un seul message, rien autour.", motives: false };
const PIECE_LOCK: Lock = { title: "Voir la pièce signalée", button: "Voir cette pièce", note: "Une seule pièce, rien autour.", motives: false };
const REPORTED_POST_LOCK: Lock = { title: "Voir la publication signalée", button: "Voir la publication", note: "Une seule publication, celle qui est signalée.", motives: false };

const https = (url: string | null): string | null => (url && /^https:\/\/[^\s]+$/.test(url) ? url : null);
const link = (label: string, url: string | null): Block[] => (https(url) ? [{ type: "link", label, url: url! }] : []);
const picture = (url: string | null): Block[] => (url ? [{ type: "image", source: { url, large: true } }] : []);
const owner = (row: { user_id: string; username: string | null }) => ({ id: row.user_id, username: say.username(row.username) });

type Draw<Kind extends ObjectKind> = (object: ObjectOf<Kind>, now: number, shut: boolean) => Screen;

function search(object: ObjectOf<"search">, now: number): Screen {
  const base = { title: "Recherche", detail: say.moment(object.created_at, now), member: owner(object) };
  if (object.erased_at) return { ...base, blocks: [note(`Effacée par le membre ${say.onDay(object.erased_at, now)}. Il ne reste que sa date, pour compter ses recherches du mois.`)] };
  const failed = object.outcome === "failure" || object.status === "failed";
  return {
    ...base,
    blocks: [
      facts(
        ["Source", say.platform(object.source_platform)],
        object.moment !== null ? ["Moment", say.duration(object.moment)] : null,
        ["Résultat", say.outcome({ status: object.status, outcome: object.outcome, kept: object.kept_count, erased: false })],
        failed ? ["Cause", say.failure(object.failure_kind)] : null,
        object.total_seconds !== null ? ["Durée", say.duration(object.total_seconds)] : null,
        ["Appels payés", say.number((object.lens_from_cache || object.source_platform === "text" ? 0 : 1) + (object.shopping_calls ?? 0))],
        object.source_platform === "photo" ? ["Sa photo", "Jamais gardée"] : null,
        object.typed || object.source_platform === "text" ? ["Ses mots", "Jamais affichés"] : null
      ),
      ...(object.source_platform === "photo" ? [] : link(object.source_platform === "instagram" ? "Ouvrir la publication" : "Ouvrir la vidéo", object.source_url)),
      ...(object.pieces.length > 0
        ? [
            heading("Pièces trouvées"),
            {
              type: "rows" as const,
              rows: object.pieces.map((piece): Row => ({
                title: piece.name,
                detail: [piece.shop ?? "Boutique inconnue", piece.wrong && "jugée fausse"].filter(Boolean).join(", "),
                value: say.money(piece.price, piece.currency) ?? "Sans prix",
                image: piece.image ? { url: piece.image } : null,
                open: { to: "object", kind: "piece", ref: piece.id },
              })),
            },
          ]
        : []),
    ],
  };
}

function piece(object: ObjectOf<"piece">, now: number): Screen {
  const price = say.money(object.price, object.currency);
  return {
    title: object.name,
    detail: object.shop ?? "Boutique inconnue",
    member: owner(object),
    blocks: [
      ...picture(object.image),
      facts(
        ["Prix", price && object.price_max !== null && object.price !== null && object.price_max > object.price ? `${price} à ${say.money(object.price_max, object.currency)}` : (price ?? "Absent")],
        object.brand ? ["Marque", object.brand] : null,
        object.in_stock !== null ? ["Stock", object.in_stock ? "En stock" : "Épuisée"] : null,
        ["Trouvée par", say.origin(object.origin)],
        object.wrong ? ["Avis du membre", say.feedback(object.wrong)] : null
      ),
      ...link("Voir chez la boutique", object.url),
      heading("D’où elle vient"),
      { type: "rows", rows: [{ title: "La recherche", detail: say.moment(object.at, now), open: { to: "object", kind: "search", ref: object.search_id } }] },
    ],
  };
}

function post(object: ObjectOf<"post">, now: number, shut: boolean): Screen {
  const base = { title: "Publication", detail: say.moment(object.at, now), member: owner(object) };
  if (shut) return { ...base, blocks: [{ type: "locked", text: "Ce membre a gardé cette publication pour lui seul.", lock: POST_LOCK }] };
  return {
    ...base,
    target: object.images.length > 0 ? { type: "post", ref: object.id } : null,
    blocks: [
      ...object.images.flatMap(picture),
      ...(object.images.length === 0 ? [note(object.media_removed_at ? "Sa photo a été retirée." : "Aucune photo.")] : []),
      ...(object.video ? [note("Une vidéo : seule son image s’affiche ici.")] : []),
      ...(object.caption ? [{ type: "quote" as const, text: object.caption }] : []),
      facts(
        ["Visible de", object.hidden_at ? "Personne, sauf son auteur" : say.audience(object.privacy, object.account_private)],
        object.hidden_at ? ["Masquée", say.moment(object.hidden_at, now)] : null,
        ["J’aime", say.number(object.likes)],
        ["Commentaires", say.number(object.comments)],
        object.votes ? ["Votes", say.count(Object.values(object.votes).reduce((sum, votes) => sum + votes, 0), "avis", "avis")] : null,
        object.piece ? ["Pièce montrée", object.piece] : null
      ),
      ...(object.open_report
        ? [heading("Signalement"), { type: "rows" as const, rows: [{ title: "Signalée", detail: say.count(object.reports, "signalement"), value: "À traiter", late: true, open: { to: "object" as const, kind: "report" as const, ref: object.open_report } }] }]
        : []),
    ],
  };
}

function wish(object: ObjectOf<"wish">, now: number): Screen {
  const seen = say.money(object.last_price, object.last_currency);
  const alerts = [object.alert && (object.target !== null ? `Sous ${say.money(object.target, object.target_currency)}` : "Baisse de prix"), object.restock && "Retour en stock"].filter(Boolean).join(", ");
  return {
    title: object.title,
    detail: `Ajoutée ${say.onDay(object.at, now)}`,
    member: owner(object),
    blocks: [
      ...picture(object.image),
      facts(
        ["Boutique", object.shop ?? "Inconnue"],
        ["Prix à l’ajout", say.money(object.price, object.currency) ?? "Absent"],
        seen ? ["Dernier prix lu", `${seen}${object.last_seen_on ? `, ${say.onDay(`${object.last_seen_on}T12:00:00Z`, now)}` : ""}`] : null,
        ["Alerte", alerts || "Aucune"],
        object.stock && object.stock !== "unknown" ? ["Stock", `${say.stock(object.stock)}${object.stock_on ? `, ${say.onDay(`${object.stock_on}T12:00:00Z`, now)}` : ""}`] : null,
        object.collections.length > 0 ? ["Collection", object.collections.join(", ")] : null,
        ["Ses amis", object.friends ? "La voient" : "Ne la voient pas"]
      ),
      ...link("Voir chez la boutique", object.url),
    ],
  };
}

function purchase(object: ObjectOf<"purchase">, now: number): Screen {
  return {
    title: object.title ?? "Pièce inconnue",
    detail: say.purchase(object.state),
    member: owner(object),
    blocks: [
      ...picture(object.image),
      facts(
        ["Ajouté", say.moment(object.at, now)],
        object.shop ? ["Boutique", object.shop] : null,
        object.network ? ["Signalé par", `${say.capital(object.network)}, le réseau de la boutique`] : null,
        ["Montant", "Jamais gardé"],
        ["Ses amis", object.friends ? "Le voient" : "Ne le voient pas"]
      ),
    ],
  };
}

function subscription(object: ObjectOf<"subscription">, now: number): Screen {
  return {
    title: `Formule ${say.formula(object.formula)}`,
    detail: say.username(object.username),
    member: owner(object),
    blocks: [
      facts(["Commencé", say.capital(say.onDay(object.at, now))], ["Payé jusqu’au", say.fullDay(object.ends_at)], ["Suite", say.renewal(object, now)], ["Paiement", "Chez Apple. Ni carte ni montant ici."]),
      heading("Son mois"),
      { type: "rows", rows: [{ title: "Quotas et coût", open: { to: "part", member: object.user_id, part: "plan" } }] },
    ],
  };
}

const AUTHOR: Record<string, string> = { user: "Profil de", post: "Publiée par", collection: "Créée par", piece: "Envoyée par" };
const REPORTED: Record<string, string> = { user: "Le profil signalé", post: "La publication signalée", comment: "Le commentaire signalé", piece: "La pièce signalée", message: "Le message signalé", collection: "La collection signalée" };
const SHUT: Record<string, [string, Lock]> = {
  message: ["Un seul message s’affichera : celui qui est signalé. Votre lecture sera notée.", MESSAGE_LOCK],
  piece: ["Une pièce envoyée à un ami est un message privé. Elle seule s’affichera, et votre lecture sera notée.", PIECE_LOCK],
  post: ["Ce membre a gardé cette publication pour lui seul. Elle seule s’affichera, et votre lecture sera notée.", REPORTED_POST_LOCK],
};

/** Ce qu'on peut décider d'un contenu signalé, ou défaire. */
function reportActions(object: ObjectOf<"report">): Block[] {
  const name = object.username ?? null;
  const type = object.target_type;
  const reason = Object.entries(object.reasons).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other";
  const hide = say.HIDEABLE[type];
  if (object.handled_at === null) {
    const actions: Action[] = [
      {
        button: "Rien à reprocher",
        title: "Rien à reprocher ?",
        effects: ["Rien ne change pour ce membre.", "Ce qui était masqué en attendant se montre de nouveau."],
        confirm: "Confirmer",
        call: { do: "decide", action: "dismiss", report: object.id },
      },
    ];
    if (object.gone) return [heading("Votre décision"), note("Ce contenu n’existe plus : il ne reste qu’à classer le signalement."), { type: "actions", actions }];
    if (hide) {
      const [the, feminine] = hide;
      actions.push({
        button: `Masquer ${the}`,
        title: `Masquer ${the} ?`,
        effects: [`Plus personne ne ${feminine ? "la" : "le"} voit, sauf son auteur.`, "L’app prévient son auteur, avec le motif.", "Vous pourrez revenir sur cette décision."],
        confirm: "Masquer",
        reason,
        call: { do: "decide", action: "hide", report: object.id },
      });
    }
    if (!object.suspended) {
      actions.push({
        button: name ? `Suspendre ${name}` : "Suspendre ce compte",
        red: true,
        title: name ? `Suspendre ${name} ?` : "Suspendre ce compte ?",
        effects: ["Ce membre ne peut plus chercher, publier, commenter, suivre ni réagir.", "L’app le prévient, avec le motif. Il peut vous écrire.", "Vous pourrez lever la suspension."],
        confirm: "Suspendre",
        reason,
        always: true,
        call: { do: "suspend", report: object.id },
      });
    }
    return [heading("Votre décision"), { type: "actions", actions }];
  }
  const standing = object.actions.find((action) => !action.undone && (action.action === "hide" || action.action === "suspend"));
  if (!standing || object.gone) return [];
  return [
    heading("Revenir sur cette décision"),
    {
      type: "actions",
      actions: [
        standing.action === "hide"
          ? { button: `Remontrer ${hide?.[0] ?? "ce contenu"}`, title: `Remontrer ${hide?.[0] ?? "ce contenu"} ?`, effects: ["Tout redevient comme avant votre décision.", "L’app prévient son auteur."], confirm: "Remontrer", call: { do: "undo", action: standing.id } }
          : { button: "Lever la suspension", title: "Lever la suspension ?", effects: ["Ce membre retrouve son compte tout de suite.", "Ce que vous avez masqué reste masqué.", "L’app le prévient."], confirm: "Lever la suspension", call: { do: "undo", action: standing.id } },
      ],
    },
  ];
}

function report(object: ObjectOf<"report">, now: number, shut: boolean): Screen {
  const type = object.target_type;
  const secret = type === "message" || type === "piece";
  const [left] = reportLeft(object.first_at, now);
  const decided = object.actions.find((action) => !action.automatic);
  const content: Block[] = [heading(REPORTED[type] ?? "Le contenu signalé")];
  if (object.gone) content.push({ type: "empty", text: "Ce contenu n’existe plus." });
  else if (shut) content.push({ type: "locked", text: SHUT[type]?.[0] ?? "Votre lecture sera notée.", lock: SHUT[type]?.[1] ?? MESSAGE_LOCK });
  else {
    for (const url of object.images ?? []) content.push({ type: "image", source: { url, large: type !== "user" }, round: type === "user" });
    if (object.tryon) content.push({ type: "image", source: { tryonMessage: object.target_id, large: true } });
    if (object.text) content.push({ type: "quote", text: object.text, ...(object.at ? { by: `${say.moment(object.at, now)}, par ${say.username(object.username)}` } : {}) });
    if (object.piece) content.push(note(`Une pièce jointe : ${object.piece}.`));
    if (!object.text && !object.piece && !object.tryon && (object.images ?? []).length === 0) content.push({ type: "empty", text: object.deleted ? "Supprimé par son auteur." : type === "user" ? "Ni photo ni bio." : "Rien à lire." });
    if (type === "collection") content.push(note(say.count(object.items ?? 0, "Envie rangée dedans", "Envies rangées dedans")));
    if (type === "post") content.push({ type: "rows", rows: [{ title: "La publication complète", detail: object.hidden_at ? "Masquée en ce moment" : "J’aime, commentaires, qui la voit", open: { to: "object", kind: "post", ref: object.target_id } }] });
    if (secret) content.push(note("Le reste de la conversation ne s’affiche pas : personne ne l’a signalé."));
    if (object.hidden_at && object.handled_at === null) content.push(note("Déjà masqué, en attendant votre décision."));
  }
  return {
    title: say.target(type),
    detail: `${type === "post" || type === "piece" || type === "collection" ? "Signalée" : "Signalé"} ${say.onDay(object.first_at, now)}`,
    member: object.user_id ? { id: object.user_id, username: say.username(object.username) } : null,
    target: !shut && !object.gone && (object.images ?? []).length > 0 ? { type, ref: object.target_id } : null,
    blocks: [
      facts(
        object.user_id ? [AUTHOR[type] ?? "Écrit par", say.username(object.username)] : null,
        ["Motif", Object.entries(object.reasons).map(([code, times]) => (times > 1 ? `${say.reason(code)} (${times})` : say.reason(code))).join(", ")],
        ["Signalé par", secret ? "La personne qui l’a reçu" : say.count(object.people, "personne")],
        object.handled_at
          ? ["Décision", decided ? `${say.decision(decided.action, type)}. ${say.moment(decided.at, now)}.${decided.reason ? ` Motif : ${say.reason(decided.reason).toLowerCase()}.` : ""}` : `Traité ${say.onDay(object.handled_at, now)}`]
          : ["Il vous reste", left.replace(/^reste /, ""), true]
      ),
      ...object.notes.map((text): Block => ({ type: "quote", text, by: "Ce qu’a écrit la personne qui signale" })),
      ...content,
      ...(shut ? [] : reportActions(object)),
    ],
  };
}

function tryonReport(object: ObjectOf<"tryon_report">, now: number, shut: boolean): Screen {
  const base = { title: "Essayage signalé", detail: say.moment(object.at, now), member: owner(object) };
  if (shut) return { ...base, blocks: [{ type: "locked", text: "Un seul essayage s’affichera : celui que ce membre a signalé. Votre lecture sera notée.", lock: TRYON_LOCK }] };
  return {
    ...base,
    blocks: [
      ...picture(object.image),
      facts(["Problème", say.tryonProblem(object.reason)], ["Pièce", object.piece ?? "Plus dans ses Envies"], ["L’image de l’essai", "Jamais gardée"]),
      ...(object.comment ? [{ type: "quote" as const, text: object.comment, by: "Ce qu’a écrit ce membre" }] : []),
    ],
  };
}

function removal(object: ObjectOf<"removal">, now: number): Screen {
  const open = object.state === "open";
  const [left] = say.left(Date.parse(object.due_at), now);
  return {
    title: "Demande de retrait",
    detail: `N° ${object.reference}`,
    member: null,
    blocks: [
      ...(object.erased_at ? [] : [{ type: "email" as const, of: "removal" as const, ref: object.id }]),
      facts(
        ["Reçue", say.moment(object.created_at, now)],
        ["Pourquoi", say.removalKind(object.kind)],
        ["Langue", say.language(object.language)],
        open ? ["Il vous reste", left.replace(/^reste /, ""), true] : ["Décision", `${say.removalState(object.state)}${object.handled_at ? `. ${say.moment(object.handled_at, now)}` : ""}${object.taken_down ? `. ${say.count(object.taken_down, "contenu masqué", "contenus masqués")}` : ""}`]
      ),
      ...(object.location ? [{ type: "quote" as const, text: object.location, by: "Où est la photo, selon la personne" }] : []),
      ...(object.work ? [{ type: "quote" as const, text: object.work, by: "Son œuvre" }] : []),
      ...(object.answer ? [{ type: "quote" as const, text: object.answer, by: "Votre réponse" }] : []),
      ...(object.erased_at ? [note(`Ce que la personne avait écrit a été effacé ${say.onDay(object.erased_at, now)}.`)] : []),
      ...(open
        ? [
            heading("Votre décision"),
            { type: "removal" as const, request: object.id, reference: object.reference },
            {
              type: "actions" as const,
              actions: [{ button: "Refuser", title: "Refuser la demande ?", effects: ["La photo reste en place.", "La personne lit votre réponse avec son numéro de suivi."], confirm: "Refuser", answer: true, call: { do: "refuse" as const, request: object.id } }],
            },
          ]
        : []),
    ],
  };
}

const DRAW: { [Kind in ObjectKind]: Draw<Kind> } = { search, piece, post, wish, purchase, subscription, report, tryon_report: tryonReport, removal };

/** null : la fiche n'existe plus. */
export async function objectScreen(fastify: FastifyInstance, kind: ObjectKind, ref: string, shut: boolean, now: number): Promise<Screen | null> {
  const object = await readObject(fastify, kind, ref);
  return object ? (DRAW[kind] as Draw<ObjectKind>)(object, now, shut) : null;
}
