// Réponses d'erreur de l'essayage, partagées par ses routes (routes/tryon.ts
// pour la photo, routes/tryonLive.ts pour la vidéo et le direct). Chaque
// phrase a sa traduction anglaise dans lib/messages.ts (tests/messages.test.ts).
import type { TryonErrorCode, TryonLiveErrorCode } from "@monapp/shared-types";
import { GENERIC_CLIENT_ERROR } from "../messages.js";
import type { TryonAccessRefusal } from "./consent.js";
import type { TryonProviderErrorKind } from "./provider.js";

export type TryonErrorBody = { error: TryonErrorCode | TryonLiveErrorCode | "invalid_request" | "file_too_large" | "server_busy" | "internal_error"; message: string };

export const FEATURE_DISABLED: TryonErrorBody = { error: "feature_disabled", message: "L'essayage virtuel n'est pas disponible." };
export const BIRTH_DATE_INVALID: TryonErrorBody = { error: "tryon_birth_date_invalid", message: "Cette date de naissance n'est pas valide." };
export const AGE_ALREADY_SET: TryonErrorBody = { error: "tryon_age_already_set", message: "Votre âge a déjà été vérifié." };
export const ACCESS_REFUSALS: Record<TryonAccessRefusal, TryonErrorBody> = {
  tryon_age_required: { error: "tryon_age_required", message: "Indiquez d'abord votre date de naissance." },
  tryon_minor: { error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes majeures." },
  tryon_consent_required: { error: "tryon_consent_required", message: "Acceptez d'abord les conditions de l'essayage virtuel." },
  tryon_consent_outdated: {
    error: "tryon_consent_outdated",
    message: "Les conditions de l'essayage virtuel ont changé. Relisez-les, puis acceptez-les à nouveau.",
  },
};
const TOO_YOUNG: TryonErrorBody = { error: "tryon_minor", message: "L'essayage virtuel est réservé aux personnes de 15 ans et plus." };
/** Le refus d'accès, avec le bon âge quand il est réglé à 15 ans. */
export function accessRefusalBody(refusal: TryonAccessRefusal, requireAdult: boolean): TryonErrorBody {
  return refusal === "tryon_minor" && !requireAdult ? TOO_YOUNG : ACCESS_REFUSALS[refusal];
}
export const ATTEST_REQUIRED: TryonErrorBody = { error: "tryon_attest_required", message: "Confirmez que cette photo est la vôtre." };
export const ITEM_NOT_FOUND: TryonErrorBody = { error: "tryon_item_not_found", message: "Pièce introuvable." };
export const ITEM_NOT_ELIGIBLE: TryonErrorBody = { error: "tryon_item_not_eligible", message: "Cette pièce ne peut pas être essayée." };
export const ITEM_NOT_WEARABLE: TryonErrorBody = {
  error: "tryon_item_not_wearable",
  message: "L'essayage ne fonctionne que pour les vêtements. Les chaussures, sacs, bijoux et accessoires ne peuvent pas être essayés.",
};
export const PHOTO_INVALID: TryonErrorBody = { error: "tryon_photo_invalid", message: "Cette photo n'a pas pu être lue. Choisissez une photo JPEG, PNG ou WebP." };
export const FILE_TOO_LARGE: TryonErrorBody = { error: "file_too_large", message: "Le fichier est trop volumineux (10 Mo maximum)." };
export const IN_PROGRESS: TryonErrorBody = { error: "tryon_in_progress", message: "Un essai est déjà en cours. Patientez quelques secondes." };
export const QUOTA_EXHAUSTED: TryonErrorBody = { error: "tryon_quota_exhausted", message: "Vous avez utilisé tous vos essais de ce mois-ci." };
export const BUDGET_REACHED: TryonErrorBody = { error: "tryon_budget_reached", message: "Les essais sont momentanément indisponibles." };
export const BUSY: TryonErrorBody = { error: "tryon_busy", message: "Les essais sont très demandés en ce moment. Réessayez dans un instant." };
export const PROVIDER_UNAVAILABLE: TryonErrorBody = { error: "tryon_provider_unavailable", message: "Le service d'essayage est momentanément indisponible. Réessayez plus tard." };
export const TIMEOUT: TryonErrorBody = { error: "tryon_timeout", message: "L'essai a pris trop de temps. Réessayez dans un instant." };
export const POSE_NOT_DETECTED: TryonErrorBody = {
  error: "tryon_pose_not_detected",
  message: "Votre silhouette n'a pas été reconnue sur cette photo. Choisissez une photo en pied ou à mi-corps, avec une seule personne et une bonne lumière.",
};
export const MODERATION_BLOCKED: TryonErrorBody = {
  error: "tryon_moderation_blocked",
  message: "Cet essai a été refusé par la modération. Choisissez une autre pièce ou une autre photo.",
};
export const IMAGE_UNREADABLE: TryonErrorBody = {
  error: "tryon_image_unreadable",
  message: "Votre photo ou l'image de la pièce n'a pas pu être utilisée. Essayez une autre photo ou une autre pièce.",
};
export const INVALID_REQUEST: TryonErrorBody = { error: "invalid_request", message: GENERIC_CLIENT_ERROR };
export const INVALID_REPORT: TryonErrorBody = { error: "invalid_request", message: "Signalement invalide." };
export const SERVER_BUSY: TryonErrorBody = { error: "server_busy", message: "Le service est très demandé en ce moment. Réessayez dans un instant." };
export const INTERNAL_ERROR: TryonErrorBody = { error: "internal_error", message: "Une erreur est survenue, réessayez." };

/** Ce que voit le membre pour chaque échec du fournisseur. */
export const PROVIDER_FAILURES: Record<TryonProviderErrorKind, { status: number; body: TryonErrorBody }> = {
  pose_not_detected: { status: 422, body: POSE_NOT_DETECTED },
  moderation_blocked: { status: 422, body: MODERATION_BLOCKED },
  image_load: { status: 422, body: IMAGE_UNREADABLE },
  invalid_input: { status: 422, body: IMAGE_UNREADABLE },
  bad_request: { status: 503, body: PROVIDER_UNAVAILABLE },
  unauthorized: { status: 503, body: PROVIDER_UNAVAILABLE },
  not_found: { status: 503, body: PROVIDER_UNAVAILABLE },
  rate_limited: { status: 503, body: BUSY },
  out_of_credits: { status: 503, body: PROVIDER_UNAVAILABLE },
  unavailable: { status: 503, body: PROVIDER_UNAVAILABLE },
  timeout: { status: 504, body: TIMEOUT },
  invalid_response: { status: 503, body: PROVIDER_UNAVAILABLE },
};

// ---- Maillots et lingerie (photo, vidéo, direct) ----
// Même code que la modération de FASHN : le site installé sait déjà le dire.
export const ITEM_INTIMATE: TryonErrorBody = { error: "tryon_moderation_blocked", message: "Les maillots de bain et la lingerie ne peuvent pas être essayés." };

// ---- Vidéo et direct (migration 0063) ----
export const ESSAYAGE_NOT_FOUND: TryonErrorBody = { error: "tryon_not_found", message: "Essai introuvable." };
export const NOT_INCLUDED: TryonErrorBody = { error: "tryon_not_included", message: "Cet essai n'est pas compris dans votre formule." };
export const VIDEO_ATTEST_REQUIRED: TryonErrorBody = { error: "tryon_attest_required", message: "Confirmez que cette vidéo est la vôtre." };
export const LIVE_ATTEST_REQUIRED: TryonErrorBody = { error: "tryon_attest_required", message: "Confirmez que c'est bien vous devant la caméra." };
export const VIDEO_INVALID: TryonErrorBody = { error: "tryon_video_invalid", message: "Cette vidéo n'a pas pu être lue. Choisissez une vidéo MP4 ou MOV." };
export const VIDEO_DURATION: TryonErrorBody = { error: "tryon_video_duration", message: "Choisissez une vidéo de 1 à 10 secondes." };
export const VIDEO_TOO_LARGE: TryonErrorBody = { error: "file_too_large", message: "La vidéo est trop volumineuse (25 Mo maximum)." };
export const VIDEO_FAILED: TryonErrorBody = { error: "tryon_video_failed", message: "La vidéo n'a pas pu être créée. Cet essai n'est pas décompté." };
export const VIDEO_UNREADABLE: TryonErrorBody = {
  error: "tryon_image_unreadable",
  message: "Votre vidéo ou l'image de la pièce n'a pas pu être utilisée. Essayez une autre vidéo ou une autre pièce.",
};
export const GARMENT_UNREADABLE: TryonErrorBody = { error: "tryon_image_unreadable", message: "L'image de cette pièce n'a pas pu être lue. Essayez une autre pièce." };
export const LIVE_ENDED: TryonErrorBody = { error: "tryon_live_ended", message: "Cet essai en direct est terminé." };
export const LIVE_UNREPORTED: TryonErrorBody = { error: "tryon_live_unreported", message: "L'essai en direct n'a pas pu démarrer plusieurs fois de suite. Réessayez demain." };
