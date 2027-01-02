// Fournisseur Decart, modèle lucy-vton-3.6 : essayage vidéo (file d'attente)
// et direct. Appelé comme le font ses SDK officiels (JavaScript 0.3.0 et
// Python, lus le 30 décembre 2026), sans les installer :
// - POST /v1/jobs/{modèle}, formulaire { data, reference_image, prompt,
//   resolution, enhance_prompt } → { job_id, status } ;
// - GET /v1/jobs/{id} → status « pending », « processing », « completed » ou
//   « failed » (Decart abandonne lui-même un essai au bout de 10 minutes) ;
// - GET /v1/jobs/{id}/content → la vidéo ;
// - POST /v1/client/tokens → un jeton de courte durée pour le téléphone,
//   limité au modèle et à la durée réservée.
// La clé permanente part dans l'en-tête X-API-KEY, vers api.decart.ai
// seulement (lib/safeFetch.ts), et n'est jamais donnée à l'app.
// Une vidéo n'est jamais envoyée deux fois : si la réponse se perd en route,
// l'essai échoue et son prix est présumé facturé (`billed`).
// Rien de ce que répond Decart n'est journalisé : les erreurs sont des sortes
// fixes (lib/tryon/provider.ts).
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { z } from "zod";
import { openPublicUrl } from "../../publicImage.js";
import { safeFetch } from "../../safeFetch.js";
import { LiveProviderError, type LiveToken, type LiveTryonProvider, type VideoContent, type VideoJobInput, type VideoJobState } from "../live.js";
import type { TryonProviderErrorKind } from "../provider.js";
import { neverConnected } from "./fashn.js";

export const DECART_API_BASE_URL = "https://api.decart.ai";
export const DECART_MODEL = "lucy-vton-3.6";
/** Délai laissé au téléphone pour se connecter (défaut de Decart ; 1 à 3 600). */
export const DECART_TOKEN_TTL_SECONDS = 60;
const HOSTS = [new URL(DECART_API_BASE_URL).hostname];

const REQUEST_TIMEOUT_MS = 10_000;
/** Lecture de la vidéo, jusqu'au bout : au rythme de la connexion du membre. */
const CONTENT_TIMEOUT_MS = 5 * 60_000;
const MAX_JSON_BYTES = 64 * 1024;

// Un numéro d'essai entre dans une adresse : jamais de « / », jamais de « .. ».
const JOB_ID = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const JOB = z.object({ job_id: JOB_ID });
const JOB_STATUS = z.object({ status: z.enum(["pending", "processing", "completed", "failed"]) });
const TOKEN = z.object({
  apiKey: z.string().regex(/^[\x21-\x7e]{8,4096}$/),
  expiresAt: z.iso.datetime({ offset: true }),
  constraints: z.object({ realtime: z.object({ maxSessionDuration: z.number().optional() }).nullish() }).nullish(),
});

function httpErrorKind(status: number): TryonProviderErrorKind {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 402) return "out_of_credits";
  if (status === 404) return "not_found";
  if (status === 400 || status === 413 || status === 415 || status === 422) return "invalid_input";
  if (status === 429) return "rate_limited";
  return status >= 500 ? "unavailable" : "bad_request";
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

/** Un fichier du formulaire, sans copie de plus que celle du Blob. */
function blobOf(bytes: Buffer, type: string): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
}

async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

/** Une petite réponse JSON, vérifiée ; « invalid_response » si elle est trop grosse ou inattendue. */
async function readJson<S extends z.ZodType>(response: Response, schema: S): Promise<z.infer<S>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const body = response.body as WebReadableStream<Uint8Array> | null;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_JSON_BYTES) throw new LiveProviderError("invalid_response", response.status);
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new LiveProviderError("invalid_response", response.status);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new LiveProviderError("invalid_response", response.status);
  return parsed.data;
}

export class DecartProvider implements LiveTryonProvider {
  readonly name = "decart" as const;
  private readonly apiKey: string;

  constructor(options: { apiKey: string }) {
    this.apiKey = options.apiKey;
  }

  /** Un appel sans effet durable : toute erreur devient une sorte fixe, jamais facturée. */
  private async call<S extends z.ZodType>(path: string, init: { method: "GET" | "POST"; json?: unknown }, schema: S): Promise<z.infer<S>> {
    try {
      const response = await safeFetch(`${DECART_API_BASE_URL}${path}`, {
        allowedHosts: HOSTS,
        method: init.method,
        headers: { "x-api-key": this.apiKey, ...(init.json === undefined ? {} : { "content-type": "application/json" }) },
        ...(init.json === undefined ? {} : { body: JSON.stringify(init.json) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        await discard(response);
        throw new LiveProviderError(httpErrorKind(response.status), response.status);
      }
      return await readJson(response, schema);
    } catch (error) {
      if (error instanceof LiveProviderError) throw error;
      throw new LiveProviderError(isTimeout(error) ? "timeout" : "unavailable");
    }
  }

  async submitVideo(input: VideoJobInput): Promise<string> {
    if (input.timeLeftMs <= 0) throw new LiveProviderError("timeout");
    const form = new FormData();
    form.append("data", blobOf(input.clip, input.clipType), input.clipType === "video/mp4" ? "video.mp4" : "video.mov");
    form.append("reference_image", blobOf(input.garment, "image/jpeg"), "piece.jpg");
    form.append("prompt", input.prompt);
    form.append("resolution", "720p");
    form.append("enhance_prompt", "true");
    let response: Response;
    try {
      response = await safeFetch(`${DECART_API_BASE_URL}/v1/jobs/${DECART_MODEL}`, {
        allowedHosts: HOSTS,
        method: "POST",
        headers: { "x-api-key": this.apiKey },
        body: form,
        signal: AbortSignal.timeout(input.timeLeftMs),
      });
    } catch (error) {
      throw new LiveProviderError(isTimeout(error) ? "timeout" : "unavailable", undefined, !neverConnected(error));
    }
    if (!response.ok) {
      await discard(response);
      // Une passerelle (502, 504…) a pu laisser passer l'envoi : présumé facturé.
      throw new LiveProviderError(httpErrorKind(response.status), response.status, response.status > 500 && response.status !== 503);
    }
    try {
      return (await readJson(response, JOB)).job_id;
    } catch (error) {
      // Accepté, mais son numéro s'est perdu : la vidéo sera facturée quand même.
      const kind = error instanceof LiveProviderError ? error.kind : isTimeout(error) ? "timeout" : "unavailable";
      throw new LiveProviderError(kind, response.status, true);
    }
  }

  async videoState(job: string): Promise<VideoJobState> {
    const { status } = await this.call(`/v1/jobs/${encodeURIComponent(job)}`, { method: "GET" }, JOB_STATUS);
    if (status === "completed") return "done";
    return status === "failed" ? "failed" : "pending";
  }

  async videoContent(job: string): Promise<VideoContent> {
    const url = `${DECART_API_BASE_URL}/v1/jobs/${encodeURIComponent(job)}/content`;
    const signal = AbortSignal.timeout(CONTENT_TIMEOUT_MS);
    try {
      const response = await fetch(url, { headers: { "x-api-key": this.apiKey }, redirect: "manual", signal });
      const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (location) {
        await discard(response);
        // Vidéo rangée ailleurs : suivie SANS la clé, et seulement vers une
        // adresse publique en https (mêmes gardes que les images des boutiques).
        const { response: file } = await openPublicUrl(new URL(location, url).toString(), { accept: "video/*" }, signal);
        return { stream: file, length: contentLength(file.headers["content-length"]) };
      }
      if (!response.ok || !response.body) {
        await discard(response);
        throw new LiveProviderError(response.ok ? "invalid_response" : httpErrorKind(response.status), response.status);
      }
      return { stream: Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), length: contentLength(response.headers.get("content-length")) };
    } catch (error) {
      if (error instanceof LiveProviderError) throw error;
      throw new LiveProviderError(isTimeout(error) ? "timeout" : "unavailable");
    }
  }

  async createToken(maxSeconds: number): Promise<LiveToken> {
    const token = await this.call(
      "/v1/client/tokens",
      { method: "POST", json: { expiresIn: DECART_TOKEN_TTL_SECONDS, allowedModels: [DECART_MODEL], constraints: { realtime: { maxSessionDuration: maxSeconds } } } },
      TOKEN
    );
    // Jamais la clé permanente, jamais un jeton plus long que la durée réservée.
    const granted = token.constraints?.realtime?.maxSessionDuration;
    if (token.apiKey === this.apiKey || (granted !== undefined && granted > maxSeconds)) throw new LiveProviderError("invalid_response");
    return { token: token.apiKey, expiresAt: token.expiresAt };
  }
}

function contentLength(raw: string | null | undefined): number | null {
  return raw && /^[1-9]\d{0,11}$/.test(raw) ? Number(raw) : null;
}
