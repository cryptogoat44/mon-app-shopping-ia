// Le journal, dit en français : ce que « Données » et les décisions y écrivent.
// Les autres lignes se disent dans la page (admin.js, journalText).
import { LIST_VIEWS } from "./lists.js";
import { PART_TITLES } from "./member.js";
import { MOTIVES, type Motive } from "./motives.js";
import { REST_PARTS, type PartName } from "./view.js";
import * as say from "./words.js";

interface Written {
  action: string;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
}

const OPENED: Record<string, string> = {
  search: "Recherche ouverte",
  piece: "Pièce ouverte",
  post: "Publication ouverte",
  wish: "Envie ouverte",
  purchase: "Achat ouvert",
  subscription: "Abonnement ouvert",
  report: "Signalement ouvert",
  tryon_report: "Essayage signalé ouvert",
  removal: "Demande de retrait ouverte",
};
const UNLOCKED: Record<string, string> = { post: "Publication privée affichée", report: "Contenu signalé affiché", tryon_report: "Essayage signalé affiché" };
/** Ces lectures visent toujours un membre : sans lui, son compte n'existe plus. */
const ALWAYS = new Set(["fiche_ouverte", "partie_ouverte"]);

/** [titre, détail] ; null : la page sait dire cette ligne. `member` : undefined si l'on ne peut pas le montrer. */
export function journalSentence(line: Written, member: string | null | undefined): [title: string, detail: string] | null {
  const old = line.old_value ?? "";
  const motive = line.reason && line.reason in MOTIVES ? `Motif : ${MOTIVES[line.reason as Motive].toLowerCase()}.` : "";
  const who = member ? `${member}.` : member === null && (ALWAYS.has(line.action) || (line.action === "email_affiche" && old === "member")) ? "Compte supprimé depuis." : "";
  const detail = (...parts: string[]) => parts.filter(Boolean).join(" ");
  const [action = "", ...rest] = old.split("_");
  const type = rest.join("_");
  switch (line.action) {
    case "recherche_pseudo":
      return ["Recherche par pseudo", ""];
    case "recherche_email":
      return ["Recherche par e-mail", detail(line.new_value === "aucun" ? "Aucun compte." : who, motive)];
    case "liste_ouverte": {
      const list = LIST_VIEWS.find((view) => view.name === old);
      return [`Liste ouverte : ${list?.title ?? old}`, detail(`${list?.filters.find((filter) => filter.key === line.new_value)?.label ?? line.new_value ?? ""}.`)];
    }
    case "fiche_ouverte":
      return ["Fiche ouverte", who];
    case "partie_ouverte":
      return [`${(REST_PARTS as readonly string[]).includes(old) ? "Tout le reste" : "Fiche"} : ${PART_TITLES[old as PartName] ?? old}`, detail(who, motive)];
    case "objet_ouvert": {
      const shut = old.endsWith("_enveloppe");
      const kind = old.replace(/_enveloppe$/, "");
      const read = line.reason !== null;
      return [(read ? UNLOCKED[kind] : undefined) ?? OPENED[kind] ?? old, detail(who, shut ? "Sans son contenu." : "", motive)];
    }
    case "email_affiche":
      return ["E-mail affiché", detail(old === "removal" ? "D’une demande de retrait." : who, motive)];
    case "decision":
      return [say.decision(action, type), detail(who, line.reason ? `Motif : ${say.reason(line.reason).toLowerCase()}.` : "")];
    case "suspension":
      return ["Compte suspendu", detail(who, `Motif : ${say.reason(line.reason).toLowerCase()}.`)];
    case "decision_annulee":
      return [say.decision(action === "suspend" ? "unsuspend" : "restore", type), who];
    case "photo_retiree":
      return ["Photo retirée", "Après une demande de retrait."];
    case "retrait_refuse":
      return ["Demande de retrait refusée", ""];
    default:
      return null;
  }
}
