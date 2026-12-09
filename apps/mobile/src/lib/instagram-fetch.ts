// Les garde-fous de la lecture de la page d'intégration d'Instagram par le téléphone : un seul hôte (avant comme
// après une redirection), 8 s, 2 Mo, l'agent d'un Safari d'iPhone. Build 9 (lot « branchement ») : RÉDUIT aux
// oui/non de la pré-lecture (lib/instagram-precheck.ts, décision 1 bis du fondateur) — la lecture des adresses des
// médias d'une publication (fetchInstagramMedia, lib/instagram-media.ts), qui servait au téléchargement des builds 7
// et 8, est retirée : aucune adresse de média n'est plus jamais lue par l'app.
import { normalizeVideoLink } from "@monapp/shared-types";
import { IG_PLAYABILITY_MAX_CHARS } from "./instagram-playability";

/** L'agent d'un Safari d'iPhone (celui qui a répondu 200 aux sondes du 5 décembre 2026). */
export const INSTAGRAM_EMBED_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
/** Au-delà, la demande est abandonnée (`timeout`) : la pré-lecture ne conclut rien, le lecteur essaie. */
export const INSTAGRAM_EMBED_TIMEOUT_MS = 8_000;
/** La page est lue au plus jusqu'à cette taille (octets annoncés, puis caractères reçus). */
export const INSTAGRAM_EMBED_MAX_BYTES = IG_PLAYABILITY_MAX_CHARS;
/** Le seul hôte admis, avant comme après une redirection. */
const EMBED_HOST = "www.instagram.com";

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
    return text.length > IG_PLAYABILITY_MAX_CHARS ? null : text;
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
