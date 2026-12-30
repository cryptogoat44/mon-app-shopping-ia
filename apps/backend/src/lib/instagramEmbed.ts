// Code d'intégration officiel d'une publication Instagram (mission « liens
// vidéo », règle 1b) : le SEUL appel du serveur vers Meta. Il sert uniquement
// à afficher le lecteur officiel dans l'app.
//
// - Appel : GET graph.facebook.com/…/instagram_oembed?url=<adresse publique>,
//   sans jeton (annonce de Meta du 15 juin 2026), 4 secondes au plus.
// - Retour du fondateur sur le build 15 (29 décembre 2026 : « quand on tape
//   réessayer, la plupart du temps ça refonctionne ») : une panne passagère de
//   Meta ou une limite de débit n'arrête plus personne. Le code d'intégration
//   est alors écrit ici, à la forme exacte de celui que Meta rend et que
//   montre le bouton « Intégrer » d'Instagram (standardEmbed) : il ne porte
//   que l'adresse publique, le lecteur officiel fait le reste. L'appel à Meta
//   ne sert plus qu'à deux choses : le pseudo du créateur, et un vrai refus
//   (compte privé, publication retirée, partage désactivé), toujours respecté.
// - Seul le champ `html` (le code d'intégration) est lu. L'adresse de la
//   miniature que Meta joint à sa réponse n'est NI lue, NI gardée, NI
//   téléchargée. Aucune image, aucune vidéo ne passe par le serveur.
// - Le pseudo du créateur : celui que Meta écrit dans ce code (« A post
//   shared by … (@pseudo) », la DERNIÈRE occurrence), sinon celui du lien de
//   la personne qui demande. Revue de sécurité : le pseudo d'un lien n'entre
//   jamais dans la mémoire partagée (sinon un seul lien fabriqué attribuait
//   un reel à n'importe quel compte, pour tous les membres, pendant 24 h).
// - Limite de Meta sans jeton : 1 000 demandes par heure. Le code d'une vidéo
//   est gardé 24 h en mémoire, le serveur s'arrête de lui-même à 900 demandes
//   par heure, et se tait 10 minutes si Meta répond « trop de demandes ».
//   Chaque membre n'envoie lui-même qu'un petit nombre de demandes vers Meta
//   (`beforeFetch`, appelée seulement quand la vidéo manque à la mémoire :
//   limite videoEmbedFetch). Dans tous ces cas, aucune demande ne part et le
//   code écrit ici est servi : le lecteur s'ouvre quand même.
// - Contenu privé, supprimé ou non intégrable : « unavailable », gardé 10 min
//   dans une PETITE mémoire à part (500 codes) : des codes inventés ne
//   chassent jamais les vrais codes d'intégration de la mémoire principale.
// - Build 11 (essai du fondateur du 15 décembre 2026) : quand Meta répond en
//   échec, la route journalise son statut HTTP et son code d'erreur
//   (`onMetaFailure`), jamais l'adresse demandée, la réponse brute ni le
//   message de Meta : de quoi distinguer nos limites, celles de Meta et un
//   vrai refus, sans donnée personnelle.
import type { VideoLink } from "@monapp/shared-types";
import { safeFetch } from "./safeFetch.js";

/** ⚠️ Version de l'API de Meta citée par son annonce du 15 juin 2026 : à
 * relever quand Meta retire cette version (voir docs/liens-video/interrupteurs.md). */
export const INSTAGRAM_OEMBED_ENDPOINT = "https://graph.facebook.com/v25.0/instagram_oembed";
/** Au-delà, le code écrit ici ouvre le lecteur : attendre plus longtemps n'apporterait que le pseudo. */
export const OEMBED_TIMEOUT_MS = 4_000;
/** Demandes à Meta par heure, au plus (sa limite est de 1 000 : marge gardée). */
export const INSTAGRAM_EMBED_HOURLY_BUDGET = 900;
const HOUR_MS = 60 * 60 * 1000;
const FOUND_TTL_MS = 24 * HOUR_MS;
const UNAVAILABLE_TTL_MS = 10 * 60 * 1000;
/** Silence après un « trop de demandes » de Meta. */
export const INSTAGRAM_EMBED_COOLDOWN_MS = 10 * 60 * 1000;
/** Codes d'intégration gardés en mémoire au plus (les plus anciens partent d'abord). */
export const INSTAGRAM_EMBED_CACHE_SIZE = 2_000;
/** Réponses « indisponible » gardées au plus, à part (les plus anciennes partent d'abord). */
export const INSTAGRAM_EMBED_MISSING_CACHE_SIZE = 500;
/** Taille maximale d'un code d'intégration accepté (ceux de Meta font quelques Ko). */
const EMBED_HTML_MAX_LENGTH = 30_000;

/** Ce que Meta a répondu en échec. Seul « unavailable » (un vrai refus) arrête le lecteur. */
export type InstagramEmbedIssue = "limit" | "unavailable" | "unreachable";
/** `standard` : pourquoi le code a été écrit ici, sans la réponse de Meta (pour le journal du serveur) ; null : le sien. */
export type StandardEmbedReason = "limit" | "unreachable" | "member_limit";
export type InstagramEmbed = { ok: true; html: string; creatorHandle: string | null; standard: StandardEmbedReason | null } | { ok: false; issue: "unavailable" };

/** Ce que l'on sait d'une demande à Meta en échec, pour le journal du serveur : le statut HTTP, le code et le
 * sous-code d'erreur de Meta (des nombres), son type d'erreur (« OAuthException »…), ou le nom de l'erreur réseau
 * (« TimeoutError »…). Jamais l'adresse, le message ni la réponse de Meta. */
export interface InstagramMetaFailure {
  issue: InstagramEmbedIssue;
  metaStatus: number | null;
  metaCode: number | null;
  metaSubcode: number | null;
  metaType: string | null;
  /** network : pas de réponse ; json : réponse illisible ; error : erreur de Meta ; no_html : 200 sans code utilisable. */
  failure: "network" | "json" | "error" | "no_html";
  networkError: string | null;
}

/** Ce que Meta a répondu, et rien d'autre : le code et le pseudo qui y est écrit ; en échec, de quoi le journaliser. */
type MetaAnswer = { ok: true; html: string; metaHandle: string | null } | { ok: false; issue: InstagramEmbedIssue; meta: InstagramMetaFailure };

const numberOrNull = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
/** Un type d'erreur de Meta : un mot court (lettres et chiffres), sinon rien. */
const shortWord = (value: unknown): string | null => (typeof value === "string" && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : null);

function metaFailure(issue: InstagramEmbedIssue, failure: InstagramMetaFailure["failure"], details: Partial<InstagramMetaFailure> = {}): MetaAnswer {
  return {
    ok: false,
    issue,
    meta: { issue, metaStatus: null, metaCode: null, metaSubcode: null, metaType: null, failure, networkError: null, ...details },
  };
}

interface Found {
  html: string;
  metaHandle: string | null;
  expiresAt: number;
}
/** Codes d'intégration trouvés (24 h). */
const found = new Map<string, Found>();
/** Codes que Meta dit indisponibles : la fin de leurs 10 minutes de mémoire. */
const missing = new Map<string, number>();
const pending = new Map<string, Promise<MetaAnswer>>();
/** Heures des demandes parties vers Meta (fenêtre glissante d'une heure). */
let calls: number[] = [];
let silentUntil = 0;

/** Tests seulement : oublie le cache, le compteur et le silence. */
export function resetInstagramEmbed(): void {
  found.clear();
  missing.clear();
  pending.clear();
  calls = [];
  silentUntil = 0;
}

/** Demandes parties vers Meta depuis une heure. */
export function instagramEmbedCalls(now: number = Date.now()): number {
  calls = calls.filter((at) => now - at < HOUR_MS);
  return calls.length;
}

/** Le pseudo, seulement s'il est écrit dans le code d'intégration : la
 * DERNIÈRE occurrence « (@pseudo) », celle de « A post shared by … » que Meta
 * écrit à la fin (le nom affiché ou la légende, choisis par le créateur,
 * viennent avant). */
export function handleInEmbed(html: string): string | null {
  let last: string | null = null;
  for (const match of html.matchAll(/\(@([A-Za-z0-9._]{1,30})\)/g)) last = match[1]!;
  return last ? last.toLowerCase() : null;
}

/** Le code d'intégration écrit ici quand Meta ne peut pas le rendre : la même forme que le sien et que celui du
 * bouton « Intégrer » d'Instagram (éprouvée avec le vrai lecteur : scripts/sonde-lecteurs.ts). L'adresse vient de parseVideoLink (packages/shared-types) : un hôte
 * fixe, une sorte connue et un code en lettres, chiffres, « _ » et « - » ; elle est quand même revérifiée. */
export function standardEmbed(link: VideoLink): string | null {
  if (!/^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[A-Za-z0-9_-]{5,64}\/$/.test(link.canonicalUrl)) return null;
  const address = `${link.canonicalUrl}?utm_source=ig_embed&amp;utm_campaign=loading`;
  return (
    `<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${address}" data-instgrm-version="14" ` +
    `style="background:#FFF; border:0; margin: 1px; max-width:540px; min-width:326px; padding:0; width:99.375%;">` +
    `<a href="${address}" target="_blank"> </a></blockquote>`
  );
}

async function askMeta(link: VideoLink): Promise<MetaAnswer> {
  // omitscript : le code est rendu sans sa balise <script> ; la page hôte de
  // l'app charge elle-même le script officiel d'Instagram (une seule adresse connue).
  const endpoint = `${INSTAGRAM_OEMBED_ENDPOINT}?url=${encodeURIComponent(link.canonicalUrl)}&omitscript=true`;
  let response: Response;
  try {
    response = await safeFetch(endpoint, { allowedHosts: ["graph.facebook.com"], signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS) });
  } catch (error) {
    // Le nom de l'erreur seulement (« TimeoutError »…) : son message peut contenir l'adresse demandée.
    return metaFailure("unreachable", "network", { networkError: error instanceof Error ? (shortWord(error.name) ?? "Error") : "unknown" });
  }
  const metaStatus = response.status;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const error = (body as { error?: { code?: unknown; error_subcode?: unknown; type?: unknown; is_transient?: unknown } } | null | undefined)?.error;
  const details = { metaStatus, metaCode: numberOrNull(error?.code), metaSubcode: numberOrNull(error?.error_subcode), metaType: shortWord(error?.type) };
  if (response.status === 429) return metaFailure("limit", "error", details);
  if (response.status >= 500) return metaFailure("unreachable", "error", details);
  if (body === undefined) return metaFailure(response.status === 404 ? "unavailable" : "unreachable", "json", details);
  if (!response.ok) {
    // Meta signale ses limites par un code d'erreur (4, 17, 32, 613), parfois avec un statut 400.
    const code = error?.code;
    if (code === 4 || code === 17 || code === 32 || code === 613) return metaFailure("limit", "error", details);
    // Un refus de CETTE publication : 100 (elle n'existe pas ou n'est pas publique), 24 (introuvable), ou un 404. Tout le
    // reste (panne passagère 1 et 2, droit ou jeton demandé…) ne dit rien d'elle : le lecteur s'ouvre, et sa page dit
    // elle-même si la vidéo n'est pas lisible.
    const refused = error?.is_transient !== true && (code === 100 || code === 24 || response.status === 404);
    return metaFailure(refused ? "unavailable" : "unreachable", "error", details);
  }
  const html = (body as { html?: unknown } | null)?.html;
  if (typeof html !== "string" || html.length === 0 || html.length > EMBED_HTML_MAX_LENGTH || !html.includes("instagram-media")) {
    return metaFailure("unreachable", "no_html", details);
  }
  // Seul ce que Meta a écrit est gardé : jamais le pseudo du lien demandé.
  return { ok: true, html, metaHandle: handleInEmbed(html) };
}

function remember(key: string, answer: MetaAnswer, now: number): void {
  if (answer.ok) {
    missing.delete(key);
    found.delete(key);
    found.set(key, { html: answer.html, metaHandle: answer.metaHandle, expiresAt: now + FOUND_TTL_MS });
    while (found.size > INSTAGRAM_EMBED_CACHE_SIZE) found.delete(found.keys().next().value!);
  } else if (answer.issue === "unavailable") {
    missing.delete(key);
    missing.set(key, now + UNAVAILABLE_TTL_MS);
    while (missing.size > INSTAGRAM_EMBED_MISSING_CACHE_SIZE) missing.delete(missing.keys().next().value!);
  }
}

/** La réponse pour CE demandeur : le pseudo écrit par Meta, sinon celui de
 * son propre lien (jamais celui du lien d'un autre membre). */
function servedTo(link: VideoLink, answer: { html: string; metaHandle: string | null }): InstagramEmbed {
  return { ok: true, html: answer.html, creatorHandle: answer.metaHandle ?? link.creatorHandle ?? null, standard: null };
}

/** Sans la réponse de Meta : le code écrit ici, jamais gardé en mémoire (la prochaine ouverture redemande à Meta). */
function servedStandard(link: VideoLink, standard: StandardEmbedReason): InstagramEmbed {
  const html = standardEmbed(link);
  return html ? { ok: true, html, creatorHandle: link.creatorHandle ?? null, standard } : { ok: false, issue: "unavailable" };
}

/** Le code d'intégration officiel d'une publication Instagram : servi par la
 * mémoire pendant 24 h, sinon demandé à Meta dans la limite horaire, sinon
 * écrit ici. Seul un vrai refus de Meta arrête le lecteur.
 * `beforeFetch` est appelée juste avant une demande qui part vraiment vers
 * Meta (jamais pour une réponse gardée en mémoire) : elle peut la refuser
 * (limite par membre) ; le code est alors écrit ici.
 * `onMetaFailure` : une fois par demande partie vers Meta et revenue en échec,
 * chez le membre qui l'a fait partir (pour le journal du serveur). */
export async function instagramEmbed(
  link: VideoLink,
  now: () => number = Date.now,
  options: { beforeFetch?: () => boolean; onMetaFailure?: (failure: InstagramMetaFailure) => void } = {}
): Promise<InstagramEmbed> {
  if (link.platform !== "instagram") return { ok: false, issue: "unavailable" };
  const at = now();
  const known = found.get(link.videoKey);
  if (known && known.expiresAt > at) return servedTo(link, known);
  const goneUntil = missing.get(link.videoKey);
  if (goneUntil !== undefined && goneUntil > at) return { ok: false, issue: "unavailable" };

  let running = pending.get(link.videoKey);
  if (!running) {
    if (at < silentUntil || instagramEmbedCalls(at) >= INSTAGRAM_EMBED_HOURLY_BUDGET) return servedStandard(link, "limit");
    if (options.beforeFetch && !options.beforeFetch()) return servedStandard(link, "member_limit");
    calls.push(at);
    running = askMeta(link)
      .then((answer) => {
        if (!answer.ok && answer.issue === "limit") silentUntil = now() + INSTAGRAM_EMBED_COOLDOWN_MS;
        remember(link.videoKey, answer, now());
        if (!answer.ok) options.onMetaFailure?.(answer.meta);
        return answer;
      })
      .finally(() => pending.delete(link.videoKey));
    pending.set(link.videoKey, running);
  }
  const answer = await running;
  if (answer.ok) return servedTo(link, answer);
  return answer.issue === "unavailable" ? { ok: false, issue: "unavailable" } : servedStandard(link, answer.issue);
}
