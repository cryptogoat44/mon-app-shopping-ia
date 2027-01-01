// « Données » : ce que le serveur envoie à la page du site d'administration. Un
// écran est une suite de blocs déjà écrits en français ; la page les dessine
// sans rien savoir de la base.
import type { ImageSource } from "./images.js";

/** Ce qui s'ouvre, une chose à la fois. */
export const OBJECTS = ["search", "piece", "post", "wish", "purchase", "subscription", "report", "tryon_report", "removal"] as const;
export type ObjectKind = (typeof OBJECTS)[number];

/** Les listes de toute l'app, et leurs filtres (le premier s'ouvre d'abord). */
export const LISTS = {
  searches: ["all", "found", "nothing", "failed"],
  pieces: ["all", "wrong", "no_price"],
  posts: ["all", "public", "not_public", "hidden"],
  wishes: ["all", "alert", "sold_out"],
  purchases: ["all", "verified", "to_confirm", "returned"],
  reports: ["open", "handled", "removals", "tryons"],
  subscriptions: ["current", "ending", "refunded"],
  costs: ["this", "last"],
} as const;
export type ListName = keyof typeof LISTS;

/** Les parties de la fiche d'un membre. Les dernières forment « Tout le reste ». */
export const REST_PARTS = [
  "comments", "likes", "tags", "followers", "following", "requests", "blocks",
  "collections", "saved", "looks", "stock", "confirmations", "clicks",
  "notifications", "settings", "devices", "exports", "removed",
] as const;
export const PARTS = ["searches", "pieces", "posts", "wishes", "purchases", "tryons", "plan", "consents", "reports", "support", "costs", "rest", ...REST_PARTS] as const;
export type PartName = (typeof PARTS)[number];
export type RestPart = (typeof REST_PARTS)[number];

/** Où mène une ligne. */
export type Target =
  | { to: "object"; kind: ObjectKind; ref: string }
  | { to: "member"; member: string }
  | { to: "part"; member: string; part: PartName; about?: string }
  | { to: "talk"; number: number };

/** Ce qu'il faut pour ouvrir : un code, et un motif à choisir si `motives`. */
export interface Lock {
  title: string;
  button: string;
  note: string;
  motives: boolean;
}

export interface Row {
  title: string;
  detail?: string;
  value?: string;
  /** Un délai court : la valeur passe en bronze. */
  late?: boolean;
  /** Rien ici : la ligne s'écrit en gris. */
  soft?: boolean;
  image?: ImageSource | null;
  open?: Target;
  lock?: Lock;
}

export type Fact = [name: string, value: string, late?: boolean];

/** Une décision à prendre : le bouton, puis la feuille qui la confirme. */
export interface Action {
  button: string;
  /** Un geste qui coûte à quelqu'un : en rouge. */
  red?: boolean;
  title: string;
  effects: string[];
  confirm: string;
  /** Le motif montré au membre : celui du signalement, déjà coché. */
  reason?: string;
  /** Une réponse à écrire, lue par la personne. */
  answer?: boolean;
  /** Un code à chaque fois. */
  always?: boolean;
  call:
    | { do: "decide"; action: "dismiss" | "hide"; report: string }
    | { do: "suspend"; report: string }
    | { do: "undo"; action: string }
    | { do: "refuse"; request: string };
}

export type Block =
  | { type: "heading"; text: string; right?: string }
  | { type: "facts"; rows: Fact[] }
  | { type: "rows"; rows: Row[] }
  | { type: "empty"; text: string }
  | { type: "note"; text: string }
  /** Ce qu'a écrit un membre : dans une bulle, jamais mêlé aux phrases du site. */
  | { type: "quote"; text: string; by?: string }
  | { type: "image"; source: ImageSource; round?: boolean }
  | { type: "link"; label: string; url: string }
  /** Une adresse e-mail cachée : un code et un motif pour la voir, soixante secondes. */
  | { type: "email"; of: "member" | "removal"; ref: string }
  | { type: "locked"; text: string; lock: Lock }
  /** Une demande de retrait à garder en main, le temps de trouver la photo. */
  | { type: "removal"; request: string; reference: string }
  | { type: "actions"; actions: Action[] };

export interface Screen {
  title: string;
  detail: string;
  /** Le membre concerné : la page s'en sert pour « Sa fiche complète ». */
  member?: { id: string; username: string } | null;
  portrait?: ImageSource | null;
  /** Le détail s'écrit en rouge : un compte suspendu. */
  alert?: boolean;
  /** Ce que la demande de retrait en main peut viser ici. */
  target?: { type: string; ref: string } | null;
  blocks: Block[];
}

export const heading = (text: string, right?: string): Block => ({ type: "heading", text, ...(right ? { right } : {}) });
/** Des faits, sans ceux qui n'existent pas. */
export const facts = (...rows: (Fact | null)[]): Block => ({ type: "facts", rows: rows.filter((row) => row !== null) });
export const rows = (list: Row[], empty: string): Block => (list.length > 0 ? { type: "rows", rows: list } : { type: "empty", text: empty });
export const note = (text: string): Block => ({ type: "note", text });
