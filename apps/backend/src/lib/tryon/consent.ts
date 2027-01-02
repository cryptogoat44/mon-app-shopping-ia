// Accès à l'essayage virtuel : statut d'âge et consentement versionné, tels
// que la base les garde (tryon_profiles, migration 0042). Le consentement
// n'est en vigueur que pour la version courante (TRYON_CONSENT_VERSION),
// acceptée et jamais retirée depuis ; une nouvelle version le fait
// redemander à tout le monde. Fonctions pures : testées sans base.
import type { TryonAgeGate, TryonConsentState, TryonErrorCode } from "@monapp/shared-types";
import { z } from "zod";

export const TRYON_PROFILE_ROW = z.object({
  age_status: z.enum(["adult", "minor"]).nullable(),
  age_checked_at: z.string().nullable(),
  consent_version: z.string().nullable(),
  consent_accepted_at: z.string().nullable(),
  consent_withdrawn_at: z.string().nullable(),
  // L'âge demandé quand le statut a été noté (0063) ; absent ou vide : 18 ans.
  age_minimum: z.number().int().nullish(),
});

/** Le profil d'essayage d'un membre (aucun tant qu'il n'a pas passé la porte d'âge). */
export type TryonProfileRow = z.infer<typeof TRYON_PROFILE_ROW>;

/** Le consentement propre à la vidéo et au direct (Decart, migration 0063) :
 * mêmes règles, colonnes à part. Lu sous la même forme que l'autre, pour que
 * les fonctions ci-dessous valent pour les deux. */
export const LIVE_PROFILE_ROW = z
  .object({
    age_status: z.enum(["adult", "minor"]).nullable(),
    age_checked_at: z.string().nullable(),
    age_minimum: z.number().int().nullish(),
    live_consent_version: z.string().nullable(),
    live_consent_accepted_at: z.string().nullable(),
    live_consent_withdrawn_at: z.string().nullable(),
  })
  .transform(
    (row): TryonProfileRow => ({
      age_status: row.age_status,
      age_checked_at: row.age_checked_at,
      age_minimum: row.age_minimum,
      consent_version: row.live_consent_version,
      consent_accepted_at: row.live_consent_accepted_at,
      consent_withdrawn_at: row.live_consent_withdrawn_at,
    })
  );

/** `requireAdult` faux (TRYON_MINIMUM_AGE=15, avec la migration 0063) : la
 * date de naissance n'est pas demandée, et la porte est dite « passée », le
 * seul mot que l'app installée comprenne pour ne pas la montrer. Deux
 * exceptions : un membre qui a donné une date de moins de 15 ans reste refusé ;
 * un membre refusé pour moins de 18 ans, sans qu'on sache s'il en a 15, est
 * interrogé une fois de plus. */
export function ageGateOf(profile: TryonProfileRow | null, requireAdult = true): TryonAgeGate {
  if (requireAdult) return profile?.age_status ?? "unknown";
  if (profile?.age_status !== "minor") return "adult";
  return profile.age_minimum === 15 ? "minor" : "unknown";
}

/** Un consentement accepté et jamais retiré depuis (quelle que soit sa
 * version) : celui que le membre peut retirer. */
export function hasStandingConsent(profile: TryonProfileRow | null): profile is TryonProfileRow & { consent_version: string } {
  return profile !== null && profile.consent_version !== null && profile.consent_accepted_at !== null && profile.consent_withdrawn_at === null;
}

/** Le consentement est-il à demander pour la version courante ? */
export function consentStateOf(profile: TryonProfileRow | null, currentVersion: string): TryonConsentState {
  return { required: !(hasStandingConsent(profile) && profile.consent_version === currentVersion), version: currentVersion };
}

export type TryonAccessRefusal = Extract<TryonErrorCode, "tryon_age_required" | "tryon_minor" | "tryon_consent_required" | "tryon_consent_outdated">;

/** Pourquoi un essai est refusé avant même de lire la photo, dans l'ordre de
 * la mission ; null si le membre peut essayer. */
export function accessRefusal(profile: TryonProfileRow | null, currentVersion: string, requireAdult = true): TryonAccessRefusal | null {
  const age = ageGateOf(profile, requireAdult);
  if (age === "unknown") return "tryon_age_required";
  if (age === "minor") return "tryon_minor";
  if (!hasStandingConsent(profile)) return "tryon_consent_required";
  return profile.consent_version === currentVersion ? null : "tryon_consent_outdated";
}

/** Ces refus, tels que l'app les reçoit (403) et sait les traiter (elle
 * redemande l'âge ou l'accord) : pour essayer, et pour envoyer ou publier
 * l'image d'un essai. */
export const ACCESS_REFUSALS: Record<TryonAccessRefusal, { error: TryonAccessRefusal; message: string }> = {
  tryon_age_required: { error: "tryon_age_required", message: "Indiquez d'abord votre date de naissance." },
  tryon_minor: { error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes majeures." },
  tryon_consent_required: { error: "tryon_consent_required", message: "Acceptez d'abord les conditions de l'essayage virtuel." },
  tryon_consent_outdated: {
    error: "tryon_consent_outdated",
    message: "Les conditions de l'essayage virtuel ont changé. Relisez-les, puis acceptez-les à nouveau.",
  },
};
