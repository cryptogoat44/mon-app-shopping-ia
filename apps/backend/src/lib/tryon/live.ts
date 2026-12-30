// Fournisseur de l'essayage vidéo et du direct, interchangeable : un fichier
// par fournisseur dans providers/ (decart.ts, liveMock.ts), choisi par
// TRYON_LIVE_PROVIDER (providers/live.ts). Les routes ne connaissent que cette
// interface. Rien n'est enregistré chez nous : la vidéo filmée part puis est
// effacée de la mémoire, la vidéo produite est relayée au membre au fil de sa
// lecture. En direct, les images vont du téléphone au fournisseur sans passer
// par ce serveur, qui ne donne qu'un jeton d'une minute.
import type { Readable } from "node:stream";
import type { LiveProviderName } from "./liveConfig.js";
import type { TryonProviderErrorKind } from "./provider.js";

export type ClipType = "video/mp4" | "video/quicktime";

export interface VideoJobInput {
  /** La vidéo filmée par le membre, vérifiée (lib/tryon/clip.ts). */
  clip: Buffer;
  clipType: ClipType;
  /** Image de la pièce : JPEG ré-encodé par le serveur. */
  garment: Buffer;
  prompt: string;
  /** Temps laissé à l'envoi, en millisecondes. */
  timeLeftMs: number;
}

export type VideoJobState = "pending" | "done" | "failed";

/** La vidéo produite, lue au fil de l'eau ; `length` si le fournisseur l'annonce. */
export interface VideoContent {
  stream: Readable;
  length: number | null;
}

/** Un jeton de courte durée, limité au modèle et à la durée réservée. */
export interface LiveToken {
  token: string;
  /** Fin du délai pour se connecter (ISO 8601). */
  expiresAt: string;
}

export interface LiveTryonProvider {
  readonly name: LiveProviderName;
  /** Envoie la vidéo ; le numéro de l'essai chez le fournisseur. */
  submitVideo(input: VideoJobInput): Promise<string>;
  videoState(job: string): Promise<VideoJobState>;
  videoContent(job: string): Promise<VideoContent>;
  createToken(maxSeconds: number): Promise<LiveToken>;
}

/** Échec du fournisseur, au message fixe : ni réponse, ni adresse, ni clé.
 * `billed` : la demande est partie sans réponse claire (délai, coupure) ; elle
 * a pu être facturée, son prix compte alors dans la dépense du mois. */
export class LiveProviderError extends Error {
  constructor(
    readonly kind: TryonProviderErrorKind,
    readonly status?: number,
    readonly billed = false
  ) {
    super(`tryon_live_${kind}`);
    this.name = "LiveProviderError";
  }
}
