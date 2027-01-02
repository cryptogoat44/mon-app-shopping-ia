// Le code d'intégration officiel d'une publication Instagram, écrit par l'app quand Meta refuse de le donner à notre
// serveur (404 « embed_unavailable »). Ce refus peut être faux ou passager, et notre serveur le garde 10 minutes : il ne
// suffit plus à fermer la porte (1er janvier 2027, lib/instagram-verdict.ts). Le lecteur s'ouvre, et la page d'Instagram dit
// elle-même si la publication se lit ; une publication vraiment privée ou retirée n'y est pas, et la carte vient.
// La même forme, au caractère près, que celle du serveur (apps/backend/src/lib/instagramEmbed.ts, standardEmbed) et du bouton
// « Intégrer » d'Instagram : l'adresse publique, rien d'autre (tests/instagram-verdict.test.ts compare les deux). Le code
// passe ensuite par le même contrôle que celui du serveur (lib/player-host-page.ts, instagramHostPage).
import { normalizeVideoLink } from "@monapp/shared-types";

export function standardInstagramEmbed(url: string): string | null {
  const canonical = normalizeVideoLink(url)?.canonicalUrl ?? "";
  if (!/^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[A-Za-z0-9_-]{5,64}\/$/.test(canonical)) return null;
  const address = `${canonical}?utm_source=ig_embed&amp;utm_campaign=loading`;
  return (
    `<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${address}" data-instgrm-version="14" ` +
    `style="background:#FFF; border:0; margin: 1px; max-width:540px; min-width:326px; padding:0; width:99.375%;">` +
    `<a href="${address}" target="_blank"> </a></blockquote>`
  );
}
