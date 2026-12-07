// Voie B (build 7, lot « branchement ») : l'ENCHAÎNEMENT d'une publication, de son lien jusqu'aux fichiers du
// téléphone que le lecteur de Spotto affiche (contrat-media.md § 1). Logique sans écran, testée avec de faux modules :
//   1. déjà gardée dans « Mes vidéos » pour ce lien → rendue tout de suite (origine « kept »), sans réseau ;
//   2. Instagram : le TÉLÉPHONE lit la page d'intégration (fetchInstagramMedia), puis télécharge (importMedia) ;
//      en cas d'échec (sauf une annulation), et seulement si le relais Instagram est allumé, qu'il accepte ce lien
//      (un reel) et que moins de 5 s se sont écoulées : notre serveur (fetchServerMedia), puis le téléchargement ;
//   3. TikTok : notre serveur, puis le téléchargement ; relais éteint → `no_media` tout de suite, sans appel ;
//   4. le temps (build 8, lot « relais ») :
//      - les fichiers : repli 12 s (MEDIA_READY_TIMEOUT_MS) après le début de leur téléchargement s'il n'a pas dépassé
//        la moitié ; au-delà de la moitié, on le laisse finir jusqu'à 20 s au plus. Le chemin du téléphone (Instagram)
//        compte, comme avant, depuis le début de l'attente (lecture de la page comprise) ;
//      - la réponse du relais (TikTok, second chemin d'Instagram) a son propre délai, 22 s depuis la demande : le
//        service vidéo se laisse 20 s pour aller chercher la publication ; les 12 s ne partent qu'ensuite ;
//      - un plafond de 35 s depuis le début de l'attente borne le tout.
//      Passé un délai, tout est annulé (les fichiers partiels sont effacés par importMedia) et l'échec rendu est
//      `timeout` ;
//   5. une seule obtention à la fois par lien : un second écran du même lien se joint à celle qui court (même
//      résultat) ; l'annulation (écran quitté, « Fermer », « ‹ Retour ») libère cet écran, et coupe tout proprement
//      quand le dernier qui l'attendait est parti.
// Tout échec mène l'écran au lecteur officiel du build 6 (le repli), sans message. Jamais d'exception ; jamais
// d'adresse de média ni d'en-tête dans un journal, une statistique ou une erreur.
import { findKept, importMedia } from "./media-library";
import { fetchInstagramMedia } from "./instagram-fetch";
import { RELAY_STATUS_TIMEOUT_MS, fetchServerMedia, relayAccepts, type RelaySwitches } from "./server-media";
import { normalizeVideoLink, parseVideoLink } from "@monapp/shared-types";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type LocalMediaItem, type MediaFailure, type RemoteMedia, type SpotMediaContext } from "./spot-media";

/** Le plus long que l'on attende un téléchargement déjà au-delà de la moitié à 12 s. */
export const MEDIA_HARD_TIMEOUT_MS = 20_000;
/** « A dépassé la moitié » : strictement plus que cette part des octets (taille connue). */
export const MEDIA_PAST_HALF = 0.5;
/** Le second chemin d'Instagram (le relais) n'est tenté que s'il s'est écoulé moins que ce temps. */
export const RELAY_SECOND_PATH_MS = 5_000;
/** La réponse du relais a son propre délai, compté depuis la demande : les 20 s que le service vidéo se laisse pour
 * aller chercher la publication, plus le transit (le serveur lui en laisse 25). */
export const RELAY_ANSWER_TIMEOUT_MS = 22_000;
/** Le plafond de toute l'obtention, depuis le début de l'attente (réponse du relais et téléchargement compris). */
export const MEDIA_TOTAL_TIMEOUT_MS = 35_000;

/** Que faire à cet instant : se replier maintenant, ou revérifier dans tant de ms. Pure. */
export function nextTimeCheck(elapsedMs: number, progress: number | null): { expire: true } | { checkInMs: number } {
  if (elapsedMs < MEDIA_READY_TIMEOUT_MS) return { checkInMs: MEDIA_READY_TIMEOUT_MS - elapsedMs };
  if (elapsedMs >= MEDIA_HARD_TIMEOUT_MS) return { expire: true };
  if (progress !== null && progress > MEDIA_PAST_HALF) return { checkInMs: MEDIA_HARD_TIMEOUT_MS - elapsedMs };
  return { expire: true };
}

/** Ce que l'obtention attend, depuis `since` : la réponse du relais (son propre délai), ou les fichiers (la règle
 * 12 s / moitié / 20 s de nextTimeCheck). */
export type AcquireClock = { waiting: "answer" | "media"; since: number };

/** Que faire à cet instant, toutes règles comprises : la réponse du relais (22 s depuis la demande), les fichiers
 * (nextTimeCheck depuis `clock.since`) et le plafond de 35 s depuis le début de l'attente. Pure. */
export function acquireTimeCheck(now: number, startedAt: number, clock: AcquireClock, progress: number | null): { expire: true } | { checkInMs: number } {
  const left = MEDIA_TOTAL_TIMEOUT_MS - (now - startedAt);
  if (left <= 0) return { expire: true };
  const waited = now - clock.since;
  const plan: { expire: true } | { checkInMs: number } =
    clock.waiting === "media" ? nextTimeCheck(waited, progress) : waited >= RELAY_ANSWER_TIMEOUT_MS ? { expire: true } : { checkInMs: RELAY_ANSWER_TIMEOUT_MS - waited };
  return "expire" in plan ? plan : { checkInMs: Math.min(plan.checkInMs, left) };
}

/** Le relais d'Instagram, en second chemin, a-t-il encore le temps d'être tenté ? Pure. */
export const relaySecondPathAllowed = (elapsedMs: number) => elapsedMs < RELAY_SECOND_PATH_MS;

/** Sorte de média pour la statistique : une vidéo seule (ou des vidéos), des photos, ou un mélange. */
export function mediaShape(items: readonly Pick<LocalMediaItem, "kind">[]): "video" | "photos" | "mixed" {
  if (items.every((item) => item.kind === "video")) return "video";
  if (items.every((item) => item.kind === "photo")) return "photos";
  return "mixed";
}

/** Un lien court TikTok (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/…) : le téléphone ne sait pas quelle publication
 * il désigne, ni si c'est une vidéo ou des photos ; notre serveur le résout. */
export const isTiktokShortLink = (url: string) => parseVideoLink(url)?.kind === "tiktok_short";

/** « Préparation de la vidéo… » ou « …des photos… » : la sorte connue, celle de l'élément qui s'ouvre (le premier :
 * le lecteur continue la même attente) ; avant, d'après le lien (un `/p/` d'Instagram est le plus souvent une
 * publication de photos ; un lien de photos TikTok en est une). Un lien court TikTok reste neutre (`post` :
 * « Ouverture de la publication… ») tant que le relais n'a pas dit ce qu'il désigne. */
export function waitingKind(remote: Pick<RemoteMedia, "items"> | null, url: string): "video" | "photos" | "post" {
  if (remote) return remote.items[0]?.kind === "photo" ? "photos" : "video";
  if (isTiktokShortLink(url)) return "post";
  const link = normalizeVideoLink(url);
  if (link?.platform === "instagram" && /\/p\//.test(link.canonicalUrl)) return "photos";
  return link?.platform === "tiktok" && /\/photo\//.test(link.canonicalUrl) ? "photos" : "video";
}

/** Lien court TikTok : l'adresse complète de la publication, telle que la lecture gratuite de notre serveur
 * (lookupVideoLink, déjà lancée pour « Pièces déjà repérées ») l'a résolue — pour chercher dans « Mes vidéos » avant
 * tout appel au relais. Attendue au plus le temps du statut du relais (4 s, lu en même temps) ; null si elle ne répond
 * pas à temps, échoue ou ne rend pas une publication TikTok (le relais prend alors la suite). Ne lève jamais. */
export async function shortLinkFullUrl(lookup: Promise<{ link: { canonicalUrl: string } | null } | null>, timeoutMs = RELAY_STATUS_TIMEOUT_MS): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const response = await Promise.race([lookup.catch(() => null), late]);
    const link = normalizeVideoLink(response?.link?.canonicalUrl);
    return link?.platform === "tiktok" ? link.canonicalUrl : null;
  } finally {
    clearTimeout(timer);
  }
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
  /** Début de l'attente (Date.now()) : le plafond et le chemin du téléphone comptent depuis là. Défaut : l'appel. */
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

// Une seule obtention à la fois par lien (et par compte) : un second écran du même lien (double toucher, second
// partage) se joint à celle qui court et reçoit le même résultat ; elle n'est coupée que quand tous l'ont quittée.
interface SharedRun {
  promise: Promise<AcquireResult>;
  inner: AbortController;
  callers: number;
  progress: Set<(fraction: number | null) => void>;
  remote: Set<(remote: RemoteMedia) => void>;
  lastProgress: number | null;
  lastRemote: RemoteMedia | null;
}
const inFlight = new Map<string, SharedRun>();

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
  let run = inFlight.get(key);
  if (!run) {
    run = startRun(ports, userId, context, opts.relay, startedAt, () => {
      if (inFlight.get(key) === run) inFlight.delete(key);
    });
    inFlight.set(key, run);
  }
  return joinRun(run, opts);
}

/** Un appelant se joint à l'obtention en cours : il reçoit son avancement (le dernier connu d'abord) et son résultat ;
 * son propre signal coupé le libère (`cancelled`), et le dernier qui part coupe l'obtention. */
function joinRun(run: SharedRun, opts: AcquireOptions): Promise<AcquireResult> {
  run.callers += 1;
  const { onProgress, onRemote } = opts;
  if (onRemote) {
    run.remote.add(onRemote);
    if (run.lastRemote) onRemote(run.lastRemote);
  }
  if (onProgress) {
    run.progress.add(onProgress);
    if (run.lastProgress !== null) onProgress(run.lastProgress);
  }
  return new Promise<AcquireResult>((resolve) => {
    let left = false;
    const leave = (result: AcquireResult) => {
      if (left) return;
      left = true;
      opts.signal?.removeEventListener("abort", onAbort);
      if (onRemote) run.remote.delete(onRemote);
      if (onProgress) run.progress.delete(onProgress);
      run.callers -= 1;
      resolve(result);
    };
    function onAbort() {
      leave({ ok: false, reason: "cancelled" });
      if (run.callers === 0) run.inner.abort();
    }
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    void run.promise.then(leave);
  });
}

/** L'obtention elle-même (une par lien), avec son délai. */
function startRun(
  ports: AcquirePorts,
  userId: string,
  context: SpotMediaContext,
  relaySwitches: AcquireOptions["relay"],
  startedAt: number,
  onSettled: () => void
): SharedRun {
  const inner = new AbortController();
  let progress: number | null = null;
  // Le chemin du téléphone (Instagram) : la règle des fichiers depuis le début de l'attente, comme avant.
  let clock: AcquireClock = { waiting: "media", since: startedAt };
  let rearm = () => {};
  const setClock = (next: AcquireClock) => {
    clock = next;
    rearm();
  };
  const run: SharedRun = { promise: Promise.resolve({ ok: false, reason: "cancelled" }), inner, callers: 0, progress: new Set(), remote: new Set(), lastProgress: null, lastRemote: null };
  const setProgress = (fraction: number | null) => {
    progress = fraction;
    run.lastProgress = fraction;
    for (const listener of [...run.progress]) listener(fraction);
  };

  const download = (remote: RemoteMedia): Promise<AcquireResult> => {
    setProgress(null);
    run.lastRemote = remote;
    for (const listener of [...run.remote]) listener(remote);
    return ports.importMedia(userId, remote, { signal: inner.signal, onProgress: setProgress });
  };
  const elapsed = () => Date.now() - startedAt;
  // Notre serveur : sa réponse a son propre délai ; la règle des fichiers ne part qu'au début de leur téléchargement.
  const viaRelay = async (): Promise<AcquireResult> => {
    setClock({ waiting: "answer", since: Date.now() });
    const server = await ports.fetchServerMedia(context, { signal: inner.signal });
    // Une réponse arrivée après le délai (ou l'écran quitté) ne lance aucun téléchargement.
    if (inner.signal.aborted) return { ok: false, reason: "cancelled" };
    if (!server.ok) return server;
    setClock({ waiting: "media", since: Date.now() });
    return download(server.media);
  };

  const chain = async (): Promise<AcquireResult> => {
    if (context.platform === "instagram") {
      const phone = await ports.fetchInstagramMedia(context, { signal: inner.signal });
      const first = phone.ok ? await download(phone.media) : phone;
      if (first.ok || first.reason === "cancelled" || inner.signal.aborted) return first;
      if (!relaySecondPathAllowed(elapsed())) return first;
      const relay = await relaySwitches;
      if (inner.signal.aborted) return { ok: false, reason: "cancelled" };
      if (!relayAccepts(context, relay) || !relaySecondPathAllowed(elapsed())) return first;
      // Le téléchargement du téléphone a échoué : son avancement ne compte plus (ni pour le délai, ni à l'écran).
      setProgress(null);
      return viaRelay();
    }
    const relay = await relaySwitches;
    if (inner.signal.aborted) return { ok: false, reason: "cancelled" };
    if (!relayAccepts(context, relay)) return { ok: false, reason: "no_media" };
    return viaRelay();
  };

  run.promise = new Promise<AcquireResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    function finish(result: AcquireResult) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      // Échec, délai ou annulation : tout ce qui court encore s'arrête (importMedia efface ses fichiers partiels).
      if (!result.ok) inner.abort();
      onSettled();
      resolve(result);
    }
    function check() {
      if (settled) return;
      if (timer) clearTimeout(timer);
      const plan = acquireTimeCheck(Date.now(), startedAt, clock, progress);
      if ("expire" in plan) return finish({ ok: false, reason: "timeout" });
      timer = setTimeout(check, plan.checkInMs);
    }
    rearm = check;
    // Coupée quand tous les écrans qui l'attendaient sont partis.
    inner.signal.addEventListener("abort", () => finish({ ok: false, reason: "cancelled" }), { once: true });
    check();
    chain().then(finish, () => finish({ ok: false, reason: "unreachable" }));
  });
  return run;
}

/** L'enchaînement du § 1 avec les vrais modules (app iPhone ; ailleurs, chaque module rend `no_media`). */
export function acquireMedia(userId: string, context: SpotMediaContext, opts: AcquireOptions): Promise<AcquireResult> {
  return runAcquire(realPorts, userId, context, opts);
}
