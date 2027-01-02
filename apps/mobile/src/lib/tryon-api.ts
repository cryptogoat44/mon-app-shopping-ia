// Essayage virtuel photo : les appels au serveur, et eux seuls, les mêmes
// pour l'app iPhone et le site (30 décembre 2026). Toutes les réponses sont
// relues (lib/tryon-read.ts). La photo part dans le corps
// de la requête, depuis la mémoire : jamais par une adresse, jamais par un
// fichier écrit quelque part. Aucun suivi d'usage (PostHog) de l'essayage.
import type { TryonAgeGateRequest, TryonConsentReadResponse, TryonConsentRequest, TryonConsentState, TryonReportRequest, TryonRunResponse, TryonStatus } from "@monapp/shared-types";
import { authorizedFetch } from "./api";
import { readLiveConsent } from "./tryon-live-read";
import { isGuid, readAgeGateResponse, readConsentReadResponse, readConsentResponse, readImagesLeft, readRunResponse, readTryonStatus } from "./tryon-read";

const TRYON_PATH = "/api/tryon";

/** Réponse du serveur sans la forme attendue (image ou état illisible). Le
 * message est un code, jamais montré tel quel. */
export class TryonResponseError extends Error {
  constructor() {
    super("tryon_response_unreadable");
    this.name = "TryonResponseError";
  }
}

async function jsonOf(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

/** Disponibilité, porte d'âge, consentement et essais restants. Illisible :
 * « éteint » (rien ne s'affiche). */
export async function fetchTryonStatus(): Promise<TryonStatus> {
  const response = await authorizedFetch(`${TRYON_PATH}/status`, { cache: "no-store" });
  return readTryonStatus(await jsonOf(response));
}

/** Porte d'âge : la date part une fois, le serveur ne garde que le statut. */
export async function submitBirthDate(birthDate: string): Promise<"adult" | "minor"> {
  const body: TryonAgeGateRequest = { birthDate };
  const response = await authorizedFetch(`${TRYON_PATH}/age-gate`, { method: "POST", body: JSON.stringify(body) });
  const ageGate = readAgeGateResponse(await jsonOf(response));
  if (!ageGate) throw new TryonResponseError();
  return ageGate;
}

/** Le consentement donné (Réglages), lisible même fonction éteinte : la ligne
 * de retrait reste là tant qu'il y en a un. Réponse illisible : erreur. */
export async function fetchTryonConsent(): Promise<TryonConsentReadResponse["consent"]> {
  return (await fetchTryonConsents()).photo;
}

type ConsentRead = TryonConsentReadResponse["consent"];

/** Les accords, lus en une demande : la photo, la vidéo, le miroir (null tant que le serveur n'a rien à y accepter ni à y
 * retirer). */
export async function fetchTryonConsents(): Promise<{ photo: ConsentRead; video: ConsentRead | null; miroir: ConsentRead | null }> {
  const response = await authorizedFetch(`${TRYON_PATH}/consent`, { cache: "no-store" });
  const body = await jsonOf(response);
  const photo = readConsentReadResponse(body);
  if (!photo) throw new TryonResponseError();
  return { photo, video: readLiveConsent(body, "video"), miroir: readLiveConsent(body, "live") };
}

/** Accepte le texte de consentement dans la version lue par la personne :
 * celle du texte affiché par ce site (TRYON_CONSENT_TEXT_VERSION). */
export async function acceptTryonConsent(version: string): Promise<TryonConsentState> {
  const body: TryonConsentRequest = { version };
  const response = await authorizedFetch(`${TRYON_PATH}/consent`, { method: "POST", body: JSON.stringify(body) });
  const consent = readConsentResponse(await jsonOf(response));
  if (!consent) throw new TryonResponseError();
  return consent;
}

/** Retire le consentement (Réglages). Possible même fonction éteinte côté serveur. `imagesLeft` : il reste des images d'essai
 * publiées ou envoyées (un serveur plus ancien ne le dit pas : non). Appelé par lib/tryon-withdraw.ts, qui pose la question. */
export async function withdrawTryonConsent(): Promise<{ consent: TryonConsentState; imagesLeft: boolean }> {
  const response = await authorizedFetch(`${TRYON_PATH}/consent`, { method: "DELETE" });
  const body = await jsonOf(response);
  const consent = readConsentResponse(body);
  if (!consent) throw new TryonResponseError();
  return { consent, imagesLeft: readImagesLeft(body) };
}

/** Efface ses images d'essai publiées ou envoyées, avec leur publication ou leur message. Seulement après son « Effacer ». */
export async function eraseTryonImages(): Promise<void> {
  await authorizedFetch(`${TRYON_PATH}/images`, { method: "DELETE" });
}

export interface TryonRunRequest {
  itemId: string;
  /** Le JPEG préparé sur l'appareil (site : lib/tryon-photo.web.ts ; iPhone : lib/tryon-own-photo.ts). */
  photo: Blob;
  /** La case obligatoire sous la photo, cochée : sans elle, rien ne part. */
  attestSelf: true;
  signal?: AbortSignal;
}

/** Lance un essai. Les champs de texte partent avant la photo : le serveur
 * les lit sans attendre le fichier. */
export async function runTryon({ itemId, photo, attestSelf, signal }: TryonRunRequest): Promise<TryonRunResponse> {
  if (!isGuid(itemId) || attestSelf !== true) throw new TryonResponseError();
  const form = new FormData();
  form.append("itemId", itemId);
  form.append("attestSelf", "true");
  form.append("photo", photo, "photo.jpg");
  const response = await authorizedFetch(TRYON_PATH, { method: "POST", body: form, ...(signal ? { signal } : {}) });
  const result = readRunResponse(await jsonOf(response));
  if (!result) throw new TryonResponseError();
  return result;
}

/** Signale un résultat : la pièce, le motif, un commentaire facultatif.
 * Aucune image ne part. Réponse 204, sans corps. */
export async function reportTryonResult(report: TryonReportRequest): Promise<void> {
  await authorizedFetch(`${TRYON_PATH}/report`, { method: "POST", body: JSON.stringify(report) });
}
