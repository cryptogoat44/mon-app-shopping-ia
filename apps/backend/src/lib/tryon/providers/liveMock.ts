// Faux fournisseur de la vidéo et du direct : un vrai composant, réservé au
// développement et aux tests (refusé en production : liveConfig.ts). Aucun
// appel réseau, aucun coût. Une vidéo est « prête » après `readyAfter`
// lectures de son état ; son contenu est un tout petit fichier factice. Le
// jeton du direct ne permet aucune connexion : il sert à dérouler l'écran.
// Les tests règlent ses échecs par son constructeur, jamais par une variable.
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { LiveProviderError, type LiveToken, type LiveTryonProvider, type VideoContent, type VideoJobInput, type VideoJobState } from "../live.js";

/** Contenu de la vidéo factice : un en-tête MP4 seul. */
export const MOCK_VIDEO = Buffer.from("00000018667479706d703432000000006d70343269736f6d", "hex");
const TOKEN_LIFE_MS = 60_000;

export interface MockLiveOptions {
  /** Lectures de l'état avant « prête » (1 par défaut : la première dit « en cours »). */
  readyAfter?: number;
  submitFailure?: LiveProviderError;
  stateFailure?: LiveProviderError;
  tokenFailure?: LiveProviderError;
  /** Chaque vidéo échoue chez le fournisseur. */
  jobFails?: boolean;
}

export class MockLiveProvider implements LiveTryonProvider {
  readonly name = "mock" as const;
  /** Ce qui a été demandé, sans aucune image : pour les tests. */
  readonly submitted: { prompt: string; clipType: string; clipBytes: number }[] = [];
  readonly tokens: number[] = [];
  private readonly reads = new Map<string, number>();

  constructor(readonly options: MockLiveOptions = {}) {}

  async submitVideo(input: VideoJobInput): Promise<string> {
    if (this.options.submitFailure) throw this.options.submitFailure;
    this.submitted.push({ prompt: input.prompt, clipType: input.clipType, clipBytes: input.clip.length });
    return `mock-${randomUUID()}`;
  }

  async videoState(job: string): Promise<VideoJobState> {
    if (this.options.stateFailure) throw this.options.stateFailure;
    const reads = (this.reads.get(job) ?? 0) + 1;
    this.reads.set(job, reads);
    if (reads <= (this.options.readyAfter ?? 1)) return "pending";
    return this.options.jobFails ? "failed" : "done";
  }

  async videoContent(): Promise<VideoContent> {
    return { stream: Readable.from([MOCK_VIDEO]), length: MOCK_VIDEO.length };
  }

  async createToken(maxSeconds: number): Promise<LiveToken> {
    if (this.options.tokenFailure) throw this.options.tokenFailure;
    this.tokens.push(maxSeconds);
    return { token: `mock_${randomUUID()}`, expiresAt: new Date(Date.now() + TOKEN_LIFE_MS).toISOString() };
  }
}
