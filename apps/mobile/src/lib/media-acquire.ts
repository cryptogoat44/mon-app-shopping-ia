// Voie B (build 7, lot « branchement ») : l'ENCHAÎNEMENT d'une publication, de son lien jusqu'aux fichiers du
// téléphone que le lecteur de Spotto affiche (contrat-media.md § 1). Logique sans écran, testée avec de faux modules :
//   1. déjà gardée dans « Mes vidéos » pour ce lien → rendue tout de suite (origine « kept »), sans réseau ;
//   2. Instagram : le TÉLÉPHONE lit la page d'intégration (fetchInstagramMedia), puis télécharge (importMedia) ;
//      en cas d'échec (sauf une annulation), et seulement si le relais Instagram est allumé, qu'il accepte ce lien
//      (un reel) et que moins de 5 s se sont écoulées : notre serveur (fetchServerMedia), puis le téléchargement ;
//   3. TikTok : notre serveur, puis le téléchargement ; relais éteint → `no_media` tout de suite, sans appel ;
//   4. le temps : repli à 12 s (MEDIA_READY_TIMEOUT_MS) si le téléchargement n'a pas commencé ou n'a pas dépassé la
//      moitié ; au-delà de la moitié, on le laisse finir jusqu'à 20 s au plus. Passé le délai, tout est annulé (les
//      fichiers partiels sont effacés par importMedia) et l'échec rendu est `timeout` ;
//   5. une seule obtention à la fois par lien : une nouvelle annule la précédente ; l'annulation (écran quitté,
//      « Fermer », « ‹ Retour ») coupe tout proprement.
// Tout échec mène l'écran au lecteur officiel du build 6 (le repli), sans message. Jamais d'exception ; jamais
// d'adresse de média ni d'en-tête dans un journal, une statistique ou une erreur.
import { findKept, importMedia } from "./media-library";
import { fetchInstagramMedia } from "./instagram-fetch";
import { fetchServerMedia, relayAccepts, type RelaySwitches } from "./server-media";
import { normalizeVideoLink } from "@monapp/shared-types";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type LocalMediaItem, type MediaFailure, type RemoteMedia, type SpotMediaContext } from "./spot-media";

/** Le plus long que l'on attende un téléchargement déjà au-delà de la moitié à 12 s. */
export const MEDIA_HARD_TIMEOUT_MS = 20_000;
/** « A dépassé la moitié » : strictement plus que cette part des octets (taille connue). */
export const MEDIA_PAST_HALF = 0.5;
/** Le second chemin d'Instagram (le relais) n'est tenté que s'il s'est écoulé moins que ce temps. */
export const RELAY_SECOND_PATH_MS = 5_000;

/** Que faire à cet instant : se replier maintenant, ou revérifier dans tant de ms. Pure. */
export function nextTimeCheck(elapsedMs: number, progress: number | null): { expire: true } | { checkInMs: number } {
  if (elapsedMs < MEDIA_READY_TIMEOUT_MS) return { checkInMs: MEDIA_READY_TIMEOUT_MS - elapsedMs };
  if (elapsedMs >= MEDIA_HARD_TIMEOUT_MS) return { expire: true };
  if (progress !== null && progress > MEDIA_PAST_HALF) return { checkInMs: MEDIA_HARD_TIMEOUT_MS - elapsedMs };
  return { expire: true };
}

/** Le relais d'Instagram, en second chemin, a-t-il encore le temps d'être tenté ? Pure. */
export const relaySecondPathAllowed = (elapsedMs: number) => elapsedMs < RELAY_SECOND_PATH_MS;

/** Sorte de média pour la statistique : une vidéo seule (ou des vidéos), des photos, ou un mélange. */
export function mediaShape(items: readonly Pick<LocalMediaItem, "kind">[]): "video" | "photos" | "mixed" {
  if (items.every((item) => item.kind === "video")) return "video";
  if (items.every((item) => item.kind === "photo")) return "photos";
  return "mixed";
}

/** « Préparation de la vidéo… » ou « …des photos… » : la sorte connue ; avant, d'après le lien (un `/p/` d'Instagram
 * est le plus souvent une publication de photos). */
export function waitingKind(remote: Pick<RemoteMedia, "items"> | null, url: string): "video" | "photos" {
  if (remote) return remote.items.every((item) => item.kind === "video") ? "video" : "photos";
  const link = normalizeVideoLink(url);
  return link?.platform === "instagram" && /\/p\//.test(link.canonicalUrl) ? "photos" : "video";
}

export type AcquireResult = { ok: true; media: LocalMedia } | { ok: false; reason: MediaFailure };

export interface AcquireOptions {
  signal?: AbortSignal;
  /** L'avancement du téléchargement (0..1), ou null quand la taille n'est pas connue. */
  onProgress?: (fraction: number | null) => void;
  /** Les éléments sont connus (leur sorte et leurs dimensions) : l'attente peut prendre leur format. */
  onRemote?: (remote: RemoteMedia) => void;
  /** Les interrupteurs du relais (ou leur lecture en cours : Instagram commence par le téléphone sans l'attendre). */
  relay: RelaySwitches | Promise<RelaySwitches>;
  /** Début de l'attente (Date.now()) : les délais comptent depuis là. Défaut : l'appel. */
  startedAt?: number;
}

/** Les modules dont l'enchaînement se sert (remplacés par de faux modules dans les tests). */
export interface AcquirePorts {
  findKept: typeof findKept;
  fetchInstagramMedia: typeof fetchInstagramMedia;
  fetchServerMedia: typeof fetchServerMedia;
  importMedia: typeof importMedia;
}

const realPorts: AcquirePorts = { findKept, fetchInstagramMedia, fetchServerMedia, importMedia };

// Une seule obtention à la fois par lien (et par compte) : la plus récente annule la précédente.
const inFlight = new Map<string, AbortController>();

/** L'enchaînement complet, avec les modules donnés. Ne lève jamais. */
export async function runAcquire(ports: AcquirePorts, userId: string, context: SpotMediaContext, opts: AcquireOptions): Promise<AcquireResult> {
  const startedAt = opts.startedAt ?? Date.now();
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  try {
    const kept = await ports.findKept(userId, context.url);
    if (kept) return { ok: true, media: kept };
  } catch {
    // « Mes vidéos » illisible : le chemin normal.
  }
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };

  const key = `${userId}|${context.url}`;
  inFlight.get(key)?.abort();
  const inner = new AbortController();
  inFlight.set(key, inner);
  let progress: number | null = null;

  const download = (remote: RemoteMedia): Promise<AcquireResult> => {
    progress = null;
    opts.onRemote?.(remote);
    return ports.importMedia(userId, remote, {
      signal: inner.signal,
      onProgress: (fraction) => {
        progress = fraction;
        opts.onProgress?.(fraction);
      },
    });
  };
  const elapsed = () => Date.now() - startedAt;

  const chain = async (): Promise<AcquireResult> => {
    if (context.platform === "instagram") {
      const phone = await ports.fetchInstagramMedia(context, { signal: inner.signal });
      const first = phone.ok ? await download(phone.media) : phone;
      if (first.ok || first.reason === "cancelled" || inner.signal.aborted) return first;
      if (!relaySecondPathAllowed(elapsed())) return first;
      const relay = await opts.relay;
      if (inner.signal.aborted) return { ok: false, reason: "cancelled" };
      if (!relayAccepts(context, relay) || !relaySecondPathAllowed(elapsed())) return first;
      const server = await ports.fetchServerMedia(context, { signal: inner.signal });
      return server.ok ? download(server.media) : server;
    }
    const relay = await opts.relay;
    if (inner.signal.aborted) return { ok: false, reason: "cancelled" };
    if (!relayAccepts(context, relay)) return { ok: false, reason: "no_media" };
    const server = await ports.fetchServerMedia(context, { signal: inner.signal });
    return server.ok ? download(server.media) : server;
  };

  return new Promise<AcquireResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = () => finish({ ok: false, reason: "cancelled" });
    function finish(result: AcquireResult) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      // Échec, délai ou annulation : tout ce qui court encore s'arrête (importMedia efface ses fichiers partiels).
      if (!result.ok) inner.abort();
      if (inFlight.get(key) === inner) inFlight.delete(key);
      resolve(result);
    }
    function check() {
      const plan = nextTimeCheck(elapsed(), progress);
      if ("expire" in plan) return finish({ ok: false, reason: "timeout" });
      timer = setTimeout(check, plan.checkInMs);
    }
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    // Annulée par une obtention plus récente du même lien.
    inner.signal.addEventListener("abort", () => finish({ ok: false, reason: "cancelled" }), { once: true });
    check();
    chain().then(finish, () => finish({ ok: false, reason: "unreachable" }));
  });
}

/** L'enchaînement du § 1 avec les vrais modules (app iPhone ; ailleurs, chaque module rend `no_media`). */
export function acquireMedia(userId: string, context: SpotMediaContext, opts: AcquireOptions): Promise<AcquireResult> {
  return runAcquire(realPorts, userId, context, opts);
}
