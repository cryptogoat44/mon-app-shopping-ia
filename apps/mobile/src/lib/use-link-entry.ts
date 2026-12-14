import { useRouter } from "expo-router";
import { clearDraft } from "./spot-draft";
import { normalizeVideoLink } from "@monapp/shared-types";
import { track } from "./analytics";
import type { JourneyEntry } from "./journey-entries";
import { linkStep } from "./link-step";
import type { PlayerLinkSource } from "./player-link";
import { pendingVideoLinks } from "./video-context";

export type LinkOutcome = { kind: "opened" } | { kind: "help" } | { kind: "refused"; message: string };

/** Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : « un petit bug à l'entrée quand on partage ») :
 * le paramètre `entree` du lecteur ouvert par un partage depuis une autre app ; il y arrive en fondu, sans glisser
 * depuis la droite (app/(app)/_layout.tsx). */
export const SHARED_LINK_ENTRY = "partage";

/** Lien collé dans le champ ou partagé depuis une autre app : une seule
 * fonction pour les deux (décision : link-step.ts). L'appelant affiche le
 * refus ou l'aide ; « opened » : le parcours a déjà changé d'écran.
 * Lien de vidéo TikTok ou Instagram (mission « liens vidéo ») : il est mis
 * en attente 10 minutes (lib/pending-video-link.ts), puis l'écran « vidéo
 * partagée » s'ouvre, sur l'app comme sur le site. Mesure du parcours : le
 * parcours commence ici, lien reconnu ; refus et aide n'en ouvrent aucun. */
/** Le parcours commence ici, lien de vidéo reconnu (mesure du parcours). */
function trackLinkOpened(platform: "tiktok" | "instagram", source: PlayerLinkSource): void {
  const entry: JourneyEntry = `link_${source}`;
  track("journey_started", { entry, link_platform: platform });
  track("player_opened", { platform, source, link_platform: platform });
}

/** Build 10 (enregistrement du fondateur du 14 décembre 2026, 00:56) : un lien de vidéo partagé pendant que le lecteur
 * est affiché : le nouveau lecteur REMPLACE l'ancien, en fondu, sans repasser par le Spotter (le même ménage que
 * « Fermer » : le brouillon de l'ancienne recherche s'en va). false : ce n'est pas un lien de vidéo, rien n'est fait
 * (le Spotter l'ouvrira et dira pourquoi). */
export function openSharedLinkHere(router: ReturnType<typeof useRouter>, text: string): boolean {
  const step = linkStep(text);
  if (step.kind !== "video") return false;
  clearDraft();
  void pendingVideoLinks.hold({ url: step.url, platform: step.platform, creatorHandle: normalizeVideoLink(step.url)?.creatorHandle ?? null });
  trackLinkOpened(step.platform, "share");
  router.replace({ pathname: "/spot/lecteur", params: { url: step.url, entree: SHARED_LINK_ENTRY } });
  return true;
}

export function useLinkEntry(): (text: string, source: PlayerLinkSource) => Promise<LinkOutcome> {
  const router = useRouter();
  return async function openLink(text, source) {
    const step = linkStep(text);
    if (step.kind !== "video") return step;
    await pendingVideoLinks.hold({ url: step.url, platform: step.platform, creatorHandle: normalizeVideoLink(step.url)?.creatorHandle ?? null });
    trackLinkOpened(step.platform, source);
    router.push({ pathname: "/spot/lecteur", params: source === "share" ? { url: step.url, entree: SHARED_LINK_ENTRY } : { url: step.url } });
    return { kind: "opened" };
  };
}
