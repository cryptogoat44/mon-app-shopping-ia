// Les accords de la vidéo et du direct (« miroir ») : deux textes, donc deux
// accords, et l'un ne vaut jamais pour l'autre (texte de l'avocat du
// 30 décembre 2026 : la vidéo filmée passe par notre serveur ; l'image du
// miroir part en direct chez Decart, qui voit aussi l'adresse IP).
// La base garde les deux dans la même colonne (tryon_profiles.live_consent_version,
// 0063), sans migration de plus : la version du texte, puis ce qu'elle couvre.
// « 2026-12-v2+video », « 2026-12-v2+live », « 2026-12-v2+video+live ».
// La base compare ce texte entier avant de réserver (tryon_reserve_v2).
// Fonctions pures : testées sans base.
import { hasStandingConsent, type TryonProfileRow } from "./consent.js";

export const LIVE_FEATURES = ["video", "live"] as const;
export type LiveFeature = (typeof LIVE_FEATURES)[number];

/** Ce que la base garde pour ces accords-là, donnés avec ce texte. */
export function storedLiveConsent(version: string, features: readonly LiveFeature[]): string {
  return [version, ...LIVE_FEATURES.filter((feature) => features.includes(feature))].join("+");
}

/** Le texte accepté et ce qu'il couvre. Sans précision (la première version du
 * texte, un seul accord pour les deux) : les deux. */
export function readLiveConsent(stored: string): { version: string; features: LiveFeature[] } {
  const [version = "", ...covered] = stored.split("+");
  return { version, features: covered.length === 0 ? [...LIVE_FEATURES] : LIVE_FEATURES.filter((feature) => covered.includes(feature)) };
}

/** Le profil vu depuis UN mode : son accord à lui, ou aucun. Les fonctions de
 * consent.ts valent alors telles quelles. */
export function profileFor(profile: TryonProfileRow | null, feature: LiveFeature): TryonProfileRow | null {
  if (profile === null || profile.consent_version === null) return profile;
  const { version, features } = readLiveConsent(profile.consent_version);
  return { ...profile, consent_version: features.includes(feature) ? version : null };
}

/** Les accords en vigueur, tels que la base les garde ; null : aucun. */
export function standingLiveConsent(profile: TryonProfileRow | null): { stored: string; version: string; features: LiveFeature[] } | null {
  if (!hasStandingConsent(profile)) return null;
  return { stored: profile.consent_version, ...readLiveConsent(profile.consent_version) };
}
