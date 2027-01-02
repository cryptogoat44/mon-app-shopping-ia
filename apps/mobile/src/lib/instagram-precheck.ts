// Build 9, lot « Instagram prévisible » (décision 1 bis : « Oui ») : la
// pré-lecture d'une publication Instagram par le TÉLÉPHONE, pour savoir avant
// d'afficher si elle se lira dans Spotto (lib/instagram-playability.ts).
// UN SEUL GET de sa page d'intégration, avec les garde-fous de
// lib/instagram-fetch.ts : un seul hôte (www.instagram.com, avant comme après
// une redirection), 8 s, 2 Mo, aucun cookie, l'agent d'un Safari d'iPhone.
// Rien n'est téléchargé, rien n'est gardé ; rien n'est écrit dans un journal,
// une erreur ou une statistique, sauf la raison.
//
// Seulement dans l'app iPhone : ailleurs (site, Android), « unreachable »
// tout de suite, sans requête. L'appelant (components/instagram-precheck-gate.tsx)
// ne l'appelle qu'avec l'accord du lecteur d'Instagram (règle du build 6 : le
// téléphone ne contacte Instagram qu'après cet accord).
import { Platform } from "react-native";
import { INSTAGRAM_EMBED_TIMEOUT_MS, INSTAGRAM_EMBED_USER_AGENT, boundedText, instagramEmbedUrl, sameHost } from "./instagram-fetch";
import { IG_UNREACHABLE, parseInstagramPlayability, type IgPlayability } from "./instagram-playability";
import { isInstagramPost } from "./player-state";

/** Les oui/non d'une publication Instagram, lus par le téléphone ; jamais une exception. */
export async function precheckInstagram(url: string, opts: { signal?: AbortSignal } = {}): Promise<IgPlayability> {
  if (Platform.OS !== "ios") return IG_UNREACHABLE;
  const embedUrl = instagramEmbedUrl(url);
  if (!embedUrl || opts.signal?.aborted) return IG_UNREACHABLE;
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
    // Redirection hors de www.instagram.com : rien n'est lu, rien n'est conclu.
    if (!sameHost(response.url)) return IG_UNREACHABLE;
    const finalUrl = response.url || null;
    const html = response.status === 200 ? await boundedText(response) : null;
    return parseInstagramPlayability({ status: response.status, finalUrl, html, video: !isInstagramPost(url) });
  } catch {
    // Aucun détail remonté (ni adresse, ni message) : seulement la raison.
    if (timedOut) return { playable: "unknown", reason: "timeout" };
    return IG_UNREACHABLE;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
