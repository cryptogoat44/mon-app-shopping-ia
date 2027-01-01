// Build 9, lot « Instagram prévisible » (décision 1 bis du fondateur : « Oui ») :
// savoir AVANT d'afficher si une publication Instagram se lira hors de
// l'application Instagram, et pourquoi sinon, en lisant quelques oui/non dans
// sa page d'intégration (étude retours8/etude/previsibilite.md § 4.1).
// Logique PURE, sans réseau, testée par vitest (imports relatifs). La demande
// elle-même : lib/instagram-precheck.ts.
//
// Règles de sûreté :
// - ne rend JAMAIS une chaîne venue de la page : seulement des oui/non, des
//   nombres et les raisons de la liste fermée ci-dessous ; aucune adresse
//   (la présence d'un fichier vidéo se juge à « une chaîne non vide », sans
//   lire l'adresse), aucun nom de compte, aucune légende, aucun titre de
//   musique ;
// - aucune exception ne sort ;
// - un cas passager (mur de connexion, réseau, page changée) ne conclut
//   jamais « non lisible » : `playable: "unknown"`, le lecteur essaie.
// Les règles « musique » et « lisible sans son » sont au conditionnel tant que
// la sonde E2 ne les a pas vues sur une vraie vidéo « Regarder sur Instagram » :
// la phrase « Sa musique est réservée… » reste derrière IG_MUSIC_REASON_CONFIRMED.
import { IG_MUSIC_REASON_CONFIRMED } from "./player-flags";

export type IgPlayability =
  | { playable: true; kind: "video" | "photos" | "mixed"; items: number; aspect: number | null; durationSeconds: number | null; lockedItems: number[]; muted: boolean }
  | { playable: false; reason: "music_locked" | "copyright_blocked" | "no_video_url" | "not_embeddable" }
  | { playable: "unknown"; reason: "login_wall" | "unreachable" | "timeout" | "page_changed" };

/** Au-delà, la page n'est pas lue (une page d'intégration pèse 226 à 350 Ko). */
export const IG_PLAYABILITY_MAX_CHARS = 2 * 1024 * 1024;
/** Occurrences de « contextJSON » essayées au plus. */
const BLOCK_TRIES = 4;
/** Éléments d'un carrousel admis (Instagram en permet 20). */
const ITEMS_MAX = 50;
const DIMENSION_MAX = 10_000;
const DURATION_MAX = 3 * 3600;
/** Une seule photo : sa page d'intégration n'a pas le bloc de la publication (vraies pages, 9 décembre), seulement la
 * photo montrée, sous cette classe (absente d'une page blanche). */
const SINGLE_PHOTO_MARK = /EmbeddedMediaImage/;
const VIDEO_TAG = /<video[\s>]/i;
/** Le titre d'une page de connexion (sonde du 8 décembre). */
const LOGIN_TITLE = /<title>[^<]*(log ?in|connexion|se connecter)/i;

export const IG_UNREACHABLE: IgPlayability = { playable: "unknown", reason: "unreachable" };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
/** Un fichier vidéo est présent : une chaîne non vide, jamais lue ni rendue. */
const hasFile = (value: unknown): boolean => typeof value === "string" && value !== "";

/** Fin d'un littéral de chaîne JSON qui commence à `start` (guillemet ouvrant), ou -1. */
function stringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    const char = text.charCodeAt(i);
    if (char === 92 /* \ */) i++;
    else if (char === 34 /* " */) return i;
  }
  return -1;
}

/** L'objet décodé du bloc `contextJSON` qui commence à `index`, ou null (même décodage que lib/instagram-media.ts). */
function blockAt(html: string, index: number): Json | null {
  const after = html.slice(index + "contextJSON".length, index + "contextJSON".length + 16);
  const head = /^"\s*:\s*"/.exec(after);
  if (!head) return null;
  const open = index + "contextJSON".length + head[0].length - 1;
  const close = stringEnd(html, open);
  if (close < 0) return null;
  let decoded: unknown = JSON.parse(html.slice(open, close + 1));
  // Échappé deux fois : une seconde lecture, pas plus.
  if (typeof decoded === "string") decoded = JSON.parse(decoded);
  if (typeof decoded === "string") decoded = JSON.parse(decoded);
  return isObject(decoded) ? decoded : null;
}

/** Le premier bloc `contextJSON` lisible de la page, décodé, ou null. Exportée pour la sonde des lecteurs
 * (apps/backend/scripts/sonde-lecteurs.ts), qui y relève les oui/non bruts de la question E2 ; rien ne change ici. */
export function findBlock(html: string): Json | null {
  let index = html.indexOf("contextJSON");
  for (let tries = 0; index >= 0 && tries < BLOCK_TRIES; tries++) {
    try {
      const block = blockAt(html, index);
      if (block) return block;
    } catch {
      // Bloc illisible : le suivant.
    }
    index = html.indexOf("contextJSON", index + 1);
  }
  return null;
}

/** L'adresse finale est-elle la page de connexion d'Instagram (chemin `/accounts/login…`) ? */
function isLoginPath(finalUrl: string | null): boolean {
  if (!finalUrl) return false;
  try {
    return new URL(finalUrl).pathname.toLowerCase().startsWith("/accounts/login");
  } catch {
    return false;
  }
}

function isVideoNode(node: Json): boolean {
  const typename = typeof node.__typename === "string" ? node.__typename : "";
  return node.is_video === true || /Video$/.test(typename);
}

/** Largeur ÷ hauteur, arrondie au centième, ou null. */
function aspectOf(node: Json): number | null {
  const dims = isObject(node.dimensions) ? node.dimensions : null;
  if (!dims) return null;
  const { width, height } = dims;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!(width >= 1 && width <= DIMENSION_MAX && height >= 1 && height <= DIMENSION_MAX)) return null;
  return Math.round((width / height) * 100) / 100;
}

function durationOf(node: Json): number | null {
  const value = node.video_duration;
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= DURATION_MAX ? Math.round(value * 10) / 10 : null;
}

function music(node: Json): Json | null {
  return isObject(node.clips_music_attribution_info) ? node.clips_music_attribution_info : null;
}

/** Ce que la page d'intégration dit de la publication. `status` : statut HTTP ; `finalUrl` : l'adresse après les
 * redirections ; `html` : la page lue (null : non lue, trop lourde ou illisible). */
export function parseInstagramPlayability(input: { status: number; finalUrl: string | null; html: string | null }): IgPlayability {
  try {
    if (isLoginPath(input.finalUrl)) return { playable: "unknown", reason: "login_wall" };
    if (input.status === 404) return { playable: false, reason: "not_embeddable" };
    if (input.status !== 200) return IG_UNREACHABLE;
    const html = input.html;
    if (typeof html !== "string" || html.length > IG_PLAYABILITY_MAX_CHARS) return IG_UNREACHABLE;
    const block = findBlock(html);
    if (!block && LOGIN_TITLE.test(html)) return { playable: "unknown", reason: "login_wall" };
    const read = block ? fromBlock(block) : null;
    if (read && read.playable !== "unknown") return read;
    if (SINGLE_PHOTO_MARK.test(html) && !VIDEO_TAG.test(html)) return { playable: true, kind: "photos", items: 1, aspect: null, durationSeconds: null, lockedItems: [], muted: false };
    return read ?? { playable: "unknown", reason: "page_changed" };
  } catch {
    return { playable: "unknown", reason: "page_changed" };
  }
}

function fromBlock(block: Json): IgPlayability {
  const context = isObject(block.context) ? block.context : {};
  const gql = isObject(block.gql_data) ? block.gql_data : null;
  const media = gql && isObject(gql.shortcode_media) ? gql.shortcode_media : null;
  // Verrouillée par les droits : aucune relance n'y change rien. Une musique du catalogue, c'est elle (la carte le dit).
  if (context.copyright_blocked === true) return { playable: false, reason: media && isVideoNode(media) && music(media)?.uses_original_audio === false ? "music_locked" : "copyright_blocked" };
  // Un bloc sans publication : on ne conclut rien (le lecteur essaie).
  if (!media) return { playable: "unknown", reason: "page_changed" };
  const muted = music(media)?.should_mute_audio === true;
  const sidecar = isObject(media.edge_sidecar_to_children) ? media.edge_sidecar_to_children : null;
  const edges = sidecar && Array.isArray(sidecar.edges) ? sidecar.edges : null;
  if (edges && edges.length > 0) {
    if (edges.length > ITEMS_MAX) return { playable: "unknown", reason: "page_changed" };
    const lockedItems: number[] = [];
    let videos = 0;
    for (const [index, edge] of edges.entries()) {
      const node = isObject(edge) && isObject(edge.node) ? edge.node : {};
      if (!isVideoNode(node)) continue;
      videos++;
      if (!hasFile(node.video_url)) lockedItems.push(index);
    }
    const first = isObject(edges[0]) && isObject(edges[0].node) ? edges[0].node : {};
    // Toute la publication verrouillée : rien à lire ici.
    if (lockedItems.length === edges.length) return { playable: false, reason: "no_video_url" };
    return { playable: true, kind: videos === 0 ? "photos" : "mixed", items: edges.length, aspect: aspectOf(media) ?? aspectOf(first), durationSeconds: null, lockedItems, muted };
  }
  if (isVideoNode(media)) {
    if (!hasFile(media.video_url)) return { playable: false, reason: music(media)?.uses_original_audio === false ? "music_locked" : "no_video_url" };
    return { playable: true, kind: "video", items: 1, aspect: aspectOf(media), durationSeconds: durationOf(media), lockedItems: [], muted };
  }
  return { playable: true, kind: "photos", items: 1, aspect: aspectOf(media), durationSeconds: null, lockedItems: [], muted: false };
}

/** La réponse de l'oEmbed de notre serveur, quand on la connaît : `refused` = 404 « embed_unavailable » (Meta refuse
 * d'intégrer la publication) ; `busy` = panne passagère ; `pending` = pas encore de réponse (ou pas demandée). */
export type IgEmbedAnswer = "ok" | "refused" | "busy" | "pending";
export type IgCardReason = "music" | "app_only" | "refused";
export type IgCardDecision = { show: "card"; reason: IgCardReason } | { show: "player" } | { show: "player_with_hint" };

/** Ce que voit la personne : la carte « À voir dans Instagram » (avec sa raison), le lecteur, ou le lecteur avec la
 * ligne passagère « La vidéo ne démarre pas ? ». Un cas inconnu ne dit JAMAIS « réservée » (jamais la carte).
 * `musicConfirmed` : la sonde E2 a confirmé la règle « musique » (IG_MUSIC_REASON_CONFIRMED). */
export function igCardDecision(input: { precheck: IgPlayability; embed: IgEmbedAnswer }, musicConfirmed: boolean = IG_MUSIC_REASON_CONFIRMED): IgCardDecision {
  if (input.embed === "refused") return { show: "card", reason: "refused" };
  const precheck = input.precheck;
  if (precheck.playable === true) return { show: "player" };
  if (precheck.playable === "unknown") return { show: "player_with_hint" };
  if (precheck.reason === "not_embeddable") return { show: "card", reason: "refused" };
  if (precheck.reason === "music_locked" && musicConfirmed) return { show: "card", reason: "music" };
  return { show: "card", reason: "app_only" };
}

/** Pour la statistique `ig_playability` : le verdict (lisible, ou la raison) et la sorte. */
export function playabilityVerdict(precheck: IgPlayability): "playable" | Extract<IgPlayability, { reason: string }>["reason"] {
  return precheck.playable === true ? "playable" : precheck.reason;
}

export function playabilityKind(precheck: IgPlayability): "video" | "photos" | "mixed" | "unknown" {
  return precheck.playable === true ? precheck.kind : "unknown";
}
