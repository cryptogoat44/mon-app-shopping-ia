// Voie B (build 7, lot 4) : le TÉLÉPHONE lit lui-même une publication Instagram
// publique, par UN seul GET de sa page d'intégration, sans vue web, sans cookie
// et sans script (contrat-media.md § 1 et § 4 ; sondes-reseau.md : adresses
// et en-tête qui ont répondu 200). Le texte de la page est lu par
// parseInstagramEmbed (instagram-media.ts, pur). Rien n'est encore branché à
// un écran : le lot « branchement » appelle cette fonction.
//
// Seulement dans l'app iPhone : ailleurs (site, Android), `no_media` tout de
// suite, sans requête. N'écrit jamais l'adresse d'un média, ni la page, dans
// un journal, une erreur ou une statistique ; ne garde rien.
import { Platform } from "react-native";
import { normalizeVideoLink } from "@monapp/shared-types";
import { INSTAGRAM_EMBED_MAX_CHARS, parseInstagramEmbed } from "./instagram-media";
import type { MediaFailure, RemoteMedia, SpotMediaContext } from "./spot-media";

/** L'agent d'un Safari d'iPhone (celui qui a répondu 200 aux sondes du 5 décembre 2026). */
export const INSTAGRAM_EMBED_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
/** Au-delà, la demande est abandonnée (`timeout`) ; le relais du serveur, puis le repli, prennent la suite. */
export const INSTAGRAM_EMBED_TIMEOUT_MS = 8_000;
/** La page est lue au plus jusqu'à cette taille (octets annoncés, puis caractères reçus). */
export const INSTAGRAM_EMBED_MAX_BYTES = INSTAGRAM_EMBED_MAX_CHARS;
/** Le seul hôte admis, avant comme après une redirection. */
const EMBED_HOST = "www.instagram.com";

export type InstagramFetchResult = { ok: true; media: RemoteMedia } | { ok: false; reason: MediaFailure };

/** L'adresse de la page d'intégration d'un lien Instagram (normalisé par normalizeVideoLink), ou null.
 * `/p/` : `…/embed/captioned/` ; `/reel/` et `/tv/` : `…/embed/` (les deux formes sondées). */
export function instagramEmbedUrl(url: string): string | null {
  const link = normalizeVideoLink(url);
  if (!link || link.platform !== "instagram") return null;
  const match = /^https:\/\/www\.instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)\/$/.exec(link.canonicalUrl);
  if (!match) return null;
  return `https://${EMBED_HOST}/${match[1]}/${match[2]}/embed/${match[1] === "p" ? "captioned/" : ""}`;
}

/** L'adresse finale (après redirection éventuelle) est-elle encore la page d'Instagram ? (Aussi pour la pré-lecture du
 * build 9, lib/instagram-precheck.ts.) */
export function sameHost(finalUrl: string | undefined | null): boolean {
  if (!finalUrl) return true;
  try {
    const url = new URL(finalUrl);
    return url.protocol === "https:" && url.hostname.toLowerCase() === EMBED_HOST;
  } catch {
    return false;
  }
}

/** Le corps, lu au plus jusqu'à la borne (par morceaux quand le moteur le permet), ou null s'il la dépasse. (Aussi pour
 * la pré-lecture du build 9.) */
export async function boundedText(response: Response): Promise<string | null> {
  const announced = Number(response.headers.get("content-length"));
  if (Number.isFinite(announced) && announced > INSTAGRAM_EMBED_MAX_BYTES) return null;
  // React Native ne donne en général pas le flux (ni toujours TextDecoder) : le texte entier, puis la borne.
  const reader = typeof TextDecoder === "function" && response.body && typeof response.body.getReader === "function" ? response.body.getReader() : null;
  if (!reader) {
    const text = await response.text();
    return text.length > INSTAGRAM_EMBED_MAX_CHARS ? null : text;
  }
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > INSTAGRAM_EMBED_MAX_BYTES) {
      void reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Les adresses des médias d'une publication Instagram publique, lues par le téléphone ; sinon pourquoi. */
export async function fetchInstagramMedia(context: SpotMediaContext, opts: { signal?: AbortSignal } = {}): Promise<InstagramFetchResult> {
  if (Platform.OS !== "ios" || context.platform !== "instagram") return { ok: false, reason: "no_media" };
  const embedUrl = instagramEmbedUrl(context.url);
  if (!embedUrl) return { ok: false, reason: "no_media" };
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, INSTAGRAM_EMBED_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetch(embedUrl, {
      method: "GET",
      credentials: "omit",
      headers: { Accept: "text/html", "User-Agent": INSTAGRAM_EMBED_USER_AGENT },
      signal: controller.signal,
    });
    // Redirection hors de www.instagram.com (page de connexion, autre site) : rien n'est lu.
    if (!sameHost(response.url)) return { ok: false, reason: "no_media" };
    if (response.status !== 200) return { ok: false, reason: "no_media" };
    const html = await boundedText(response);
    if (html === null) return { ok: false, reason: "no_media" };
    const parsed = parseInstagramEmbed(html);
    if (!parsed.ok) return parsed;
    return {
      ok: true,
      media: {
        context: { url: context.url, platform: "instagram", creatorHandle: context.creatorHandle ?? parsed.creatorHandle },
        items: parsed.items,
        origin: "phone",
      },
    };
  } catch {
    // Aucun détail remonté (ni adresse, ni message) : seulement la raison.
    if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
    return { ok: false, reason: timedOut ? "timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
