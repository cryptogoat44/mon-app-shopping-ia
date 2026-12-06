// Voie B (build 7, lot 4) : lire une publication Instagram dans le HTML brut de
// sa page d'intégration (`…/embed/captioned/`), sans vue web ni JavaScript.
// Les sondes du 5 décembre 2026 (contrat-media.md § 4) ont établi que ce HTML
// contient un bloc JSON échappé, `contextJSON`, avec toute la publication :
// racine `context` (`copyright_blocked`…) et `gql_data.shortcode_media`
// (reel : `video_url` ; photo : `display_resources` ; carrousel :
// `edge_sidecar_to_children.edges[].node`, complet et dans l'ordre).
// Logique PURE, sans réseau, testée par vitest (imports relatifs).
//
// Règles de sûreté : seules les adresses `https:` d'un hôte qui finit par
// « .cdninstagram.com » ou « .fbcdn.net » sont admises (c'est le SEUL fichier de
// l'app qui nomme ces hôtes : garde-fou apps/backend/tests/aucunMediaTiktokInstagram.test.ts).
// Un seul élément inutilisable, et toute la publication rend `no_media` (jamais
// un carrousel à trous). Aucune exception ne sort. Les adresses rendues
// expirent : l'appelant ne les garde jamais, ni ne les écrit nulle part.
import { MEDIA_MAX_ITEMS, type MediaFailure, type RemoteMediaItem } from "./spot-media";

/** Au-delà, la page n'est pas lue (une page d'intégration pèse 226 à 350 Ko). */
export const INSTAGRAM_EMBED_MAX_CHARS = 2 * 1024 * 1024;
/** Hôtes des fichiers d'Instagram admis (suffixes, point compris). */
export const INSTAGRAM_MEDIA_HOST_SUFFIXES = [".cdninstagram.com", ".fbcdn.net"] as const;
/** Une adresse signée fait quelques centaines de caractères. */
const URL_MAX_LENGTH = 4096;
/** Largeur ou hauteur admise, en pixels (Instagram sert au plus 1440 × 1920). */
const DIMENSION_MAX = 10_000;
/** Durée admise d'une vidéo, en secondes. */
const DURATION_MAX = 3 * 3600;
/** Occurrences de « contextJSON » essayées au plus. */
const BLOCK_TRIES = 4;
const HANDLE = /^[a-z0-9._]{1,30}$/;

export type InstagramEmbedResult = { ok: true; items: RemoteMediaItem[]; creatorHandle: string | null } | { ok: false; reason: MediaFailure };

const NONE: InstagramEmbedResult = { ok: false, reason: "no_media" };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** L'adresse d'un fichier d'Instagram, si elle est admise ; sinon null. */
export function safeInstagramMediaUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > URL_MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  const host = url.hostname.toLowerCase();
  return INSTAGRAM_MEDIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length) ? url.toString() : null;
}

/** Une dimension : un nombre entier plausible ; absent → null ; absurde → undefined (refus). */
function dimension(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > DIMENSION_MAX) return undefined;
  return Math.round(value);
}

function duration(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= DURATION_MAX ? value : null;
}

/** Fin d'un littéral de chaîne JSON qui commence à `start` (guillemet ouvrant), ou -1. */
function stringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    const char = text.charCodeAt(i);
    if (char === 92 /* \ */) i++;
    else if (char === 34 /* " */) return i;
  }
  return -1;
}

/** L'objet décodé du bloc `contextJSON` qui commence à `index`, ou null. */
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

/** La plus grande image admise d'un élément : `display_resources`, sinon `display_url`. */
function bestPhoto(node: Json, width: number | null, height: number | null): RemoteMediaItem | null {
  let best: { url: string; width: number; height: number } | null = null;
  const resources = Array.isArray(node.display_resources) ? node.display_resources : [];
  for (const resource of resources.slice(0, 64)) {
    if (!isObject(resource)) continue;
    const url = safeInstagramMediaUrl(resource.src);
    const w = dimension(resource.config_width);
    const h = dimension(resource.config_height);
    if (url === null || typeof w !== "number" || typeof h !== "number") continue;
    if (best === null || w * h > best.width * best.height) best = { url, width: w, height: h };
  }
  if (best) return { kind: "photo", url: best.url, width: best.width, height: best.height };
  const url = safeInstagramMediaUrl(node.display_url);
  return url === null ? null : { kind: "photo", url, width, height };
}

/** Un élément de la publication, ou null s'il est inutilisable. */
function itemFrom(node: unknown): RemoteMediaItem | null {
  if (!isObject(node)) return null;
  const dims = isObject(node.dimensions) ? node.dimensions : {};
  const width = dimension(dims.width);
  const height = dimension(dims.height);
  if (width === undefined || height === undefined) return null;
  const typename = typeof node.__typename === "string" ? node.__typename : "";
  const isVideo = node.is_video === true || /Video$/.test(typename);
  if (isVideo) {
    // Reel « Regarder sur Instagram » : pas d'adresse, rien n'est inventé.
    const url = safeInstagramMediaUrl(node.video_url);
    return url === null ? null : { kind: "video", url, width, height, durationSeconds: duration(node.video_duration) };
  }
  return bestPhoto(node, width, height);
}

function handleOf(media: Json): string | null {
  const owner = isObject(media.owner) ? media.owner : null;
  const name = owner && typeof owner.username === "string" ? owner.username.toLowerCase() : "";
  return HANDLE.test(name) ? name : null;
}

/** Ce que la page d'intégration contient : les éléments dans l'ordre et le nom du compte, ou `no_media`. */
export function parseInstagramEmbed(html: string): InstagramEmbedResult {
  try {
    if (typeof html !== "string" || html.length === 0 || html.length > INSTAGRAM_EMBED_MAX_CHARS) return NONE;
    let index = html.indexOf("contextJSON");
    for (let tries = 0; index >= 0 && tries < BLOCK_TRIES; tries++) {
      let block: Json | null = null;
      try {
        block = blockAt(html, index);
      } catch {
        block = null;
      }
      if (block) return fromBlock(block);
      index = html.indexOf("contextJSON", index + 1);
    }
    return NONE;
  } catch {
    return NONE;
  }
}

function fromBlock(block: Json): InstagramEmbedResult {
  const context = isObject(block.context) ? block.context : {};
  if (context.copyright_blocked === true) return NONE;
  const gql = isObject(block.gql_data) ? block.gql_data : null;
  const media = gql && isObject(gql.shortcode_media) ? gql.shortcode_media : null;
  if (!media) return NONE;
  const sidecar = isObject(media.edge_sidecar_to_children) ? media.edge_sidecar_to_children : null;
  const edges = sidecar && Array.isArray(sidecar.edges) ? sidecar.edges : null;
  let items: RemoteMediaItem[];
  if (edges && edges.length > 0) {
    if (edges.length > MEDIA_MAX_ITEMS) return NONE;
    items = [];
    for (const edge of edges) {
      const item = itemFrom(isObject(edge) ? edge.node : null);
      // Jamais un carrousel à trous.
      if (item === null) return NONE;
      items.push(item);
    }
  } else {
    const item = itemFrom(media);
    if (item === null) return NONE;
    items = [item];
  }
  return { ok: true, items, creatorHandle: handleOf(media) };
}
