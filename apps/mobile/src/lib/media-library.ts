// « Mes vidéos » (build 7, voie B, lot « garder ») : le téléchargement des
// publications TikTok et Instagram sur le téléphone, et leur bibliothèque
// locale de 30 jours. App iPhone seulement : sur Android et le site, rien
// n'est gardé ni téléchargé (media-library.web.ts pour le site).
//
// Où : `Paths.cache/mes-videos/<identifiant du compte>/` — un sous-dossier par
// publication gardée (`m_…` : ses fichiers et son affiche), un `index.json`
// écrit de façon atomique (index.tmp puis remplacement), une écriture à la
// fois. Le dossier Caches d'iOS n'est jamais sauvegardé dans iCloud ni sur
// l'ordinateur ; iOS peut le vider s'il manque de place (index et fichiers
// partent alors ensemble). Les règles (30 jours, plafonds, ménage) sont dans
// media-library-rules.ts, pures et testées.
//
// Vie privée (la première règle du fondateur) :
//  - une adresse de média (elle expire) n'est jamais écrite dans l'index, un
//    journal, une statistique ou une erreur remontée : seuls le lien public
//    de la publication, ses fichiers et leurs tailles sont notés ;
//  - un compte ne voit jamais les médias d'un autre : un dossier par compte,
//    et tout dossier qui n'est pas celui du compte connecté est effacé
//    (keepOnlyOwner, appelé à chaque changement de session) ;
//  - « Effacer l'historique » (removeAll), supprimer une recherche
//    (forgetSearch) et la déconnexion (keepOnlyOwner(null)) retirent les médias.
// Rien ici n'appelle notre serveur ; les fichiers ne quittent jamais le téléphone.
//
// Build 9 (lot « traces », MOMENT_TRACES, éteint jusqu'au lot « branchement ») : ce module devient le magasin des
// TRACES — plus aucun fichier de TikTok ni d'Instagram n'est gardé. Voir la partie « traces » à la fin : les mêmes
// fonctions publiques (listKept, remove, removeAll, forgetSearch, keepOnlyOwner, sweep) passent alors par elle, et
// celles du téléchargement des builds 7-8 ne gardent ni ne rendent plus rien (le lot « branchement » les retire).
import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import type { VideoPlatform } from "@monapp/shared-types";
import type { LocalMedia, LocalMediaItem, MediaFailure, RemoteMedia } from "./spot-media";
import { MOMENT_TRACES } from "./player-flags";
import { PLAYER_SNAPSHOT_FOLDER } from "./player-snapshot-files";
import {
  DOWNLOAD_CONCURRENCY,
  ENTRY_PREFIX,
  INDEX_FILE,
  MOMENT_IMAGE_MAX_BYTES,
  MOMENT_MIN_FREE_BYTES,
  MOMENT_IMAGE_PREFIX,
  TRACE_FOLDER,
  addTraceMoment,
  emptyTraceIndex,
  findTrace,
  forgetTraceSearch,
  momentExtension,
  parseTraceIndex,
  planTraceSweep,
  removeTraceEntry,
  serializeTraceIndex,
  touchTrace,
  traceKind,
  traceSeconds,
  traceView,
  tracesFromLegacy,
  mergeTraces,
  visibleTraceEntries,
  type MomentTrace,
  type TraceImage,
  type TraceIndex,
  type TraceInput,
  INDEX_TEMP_FILE,
  LIBRARY_FOLDER,
  PARTIAL_PREFIX,
  POSTER_FILE,
  SESSION_PREFIX,
  checkRemote,
  emptyIndex,
  entryIntact,
  forgetSearchPlan,
  isExpired,
  itemFileName,
  itemTooLarge,
  keptView,
  libraryKey,
  libraryKind,
  momentFor,
  normalizeMoment,
  overallProgress,
  ownerFolder,
  parseIndex,
  planKeep,
  planSweep,
  serializeIndex,
  sniffType,
  strangerFolders,
  typeMatches,
  visibleEntries,
  addMoment,
  type ImportMediaOptions,
  type ImportMediaResult,
  type KeptMedia,
  type LibraryEntry,
  type LibraryKind,
  type LibraryFile,
  type LibraryIndex,
  type MomentInput,
} from "./media-library-rules";
import { makePoster } from "./media-poster";
import { createSerialQueue } from "./push-forget";
import { track } from "./analytics";

export type { ImportMediaOptions, ImportMediaResult, KeptMedia, MomentInput, MomentTrace, TraceInput } from "./media-library-rules";

/** Le lecteur de Spotto n'existe que dans l'app iPhone (règle du build 7). */
const enabled = Platform.OS === "ios";

// Une écriture à la fois (index et dossiers), dans l'ordre demandé.
const serial = createSerialQueue();
// Les dossiers partiels des téléchargements en cours : ni le ménage ni « tout retirer » n'y touchent.
const liveFolders = new Set<string>();
// La seule séance gardée (la dernière publication servie sans être gardée) ;
// la précédente est effacée dès qu'une nouvelle est créée.
let currentSession: { owner: string; name: string } | null = null;
// La dernière publication servie (celle qui est à l'écran) : jamais retirée pour faire de la place.
let onScreen: string | null = null;
// Le ménage : une fois par visite et par compte.
let sweptFor: string | null = null;

const listeners = new Set<() => void>();
/** Prévenu après chaque changement de la bibliothèque (la rangée et Réglages se relisent). */
export function subscribeLibrary(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // Un écran qui échoue n'empêche pas les autres d'être prévenus.
    }
  }
}

// ---- Les dossiers ----

function rootDir(): Directory {
  return new Directory(Paths.cache, LIBRARY_FOLDER);
}

function ownerDir(owner: string): Directory {
  return new Directory(rootDir(), owner);
}

function randomName(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function childNames(directory: Directory): string[] {
  try {
    if (!directory.exists) return [];
    return directory.list().map((child) => child.name);
  } catch {
    return [];
  }
}

function deleteChild(parent: Directory, name: string): void {
  try {
    const folder = new Directory(parent, name);
    if (folder.exists) {
      folder.delete();
      return;
    }
    const file = new File(parent, name);
    if (file.exists) file.delete();
  } catch {
    // Déjà effacé (iOS vide parfois le cache) : rien à faire.
  }
}

function sizeOf(directory: Directory, name: string): number | null {
  try {
    const file = new File(directory, name);
    return file.exists ? file.size : null;
  } catch {
    return null;
  }
}

/** L'index du compte. Illisible, d'une autre version ou d'un autre compte :
 * on repart de rien, et tout ce que contient le dossier est effacé. */
function readIndex(owner: string): LibraryIndex {
  const folder = ownerDir(owner);
  let raw: string | null = null;
  try {
    const file = new File(folder, INDEX_FILE);
    raw = file.exists ? file.textSync() : null;
  } catch {
    raw = "";
  }
  if (raw === null) {
    const recovered = recoverIndex(folder, owner);
    if (recovered) return recovered;
  }
  const index = parseIndex(raw, owner);
  if (index) return index;
  for (const name of childNames(folder)) deleteChild(folder, name);
  return emptyIndex(owner);
}

/** index.json manque mais index.tmp est là : l'app a été arrêtée entre les
 * deux temps du remplacement (iOS efface index.json, puis déplace index.tmp).
 * index.tmp, s'il est lisible et de ce compte, devient index.json ; sinon il
 * est effacé. Sans cela, le ménage prendrait toutes les publications pour
 * des dossiers sans entrée. */
function recoverIndex(folder: Directory, owner: string): LibraryIndex | null {
  try {
    const temp = new File(folder, INDEX_TEMP_FILE);
    if (!temp.exists) return null;
    const raw = temp.textSync();
    const index = raw ? parseIndex(raw, owner) : null;
    if (!index) {
      temp.delete();
      return null;
    }
    temp.moveSync(new File(folder, INDEX_FILE), { overwrite: true });
    return index;
  } catch {
    return null;
  }
}

/** Écriture atomique : index.tmp, puis remplacement d'index.json (repris par recoverIndex si l'app s'arrête entre les deux). */
function writeIndex(index: LibraryIndex): void {
  const folder = ownerDir(index.owner);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const temp = new File(folder, INDEX_TEMP_FILE);
  temp.write(serializeIndex(index));
  temp.moveSync(new File(folder, INDEX_FILE), { overwrite: true });
}

function intact(owner: string, entry: LibraryEntry): boolean {
  const folder = new Directory(ownerDir(owner), entry.id);
  return entryIntact(entry, (name) => sizeOf(folder, name));
}

function localItems(folder: Directory, files: readonly LibraryFile[]): LocalMediaItem[] {
  return files.map((file): LocalMediaItem => {
    const uri = new File(folder, file.name).uri;
    return file.kind === "video"
      ? { kind: "video", uri, width: file.width, height: file.height, durationSeconds: file.durationSeconds, bytes: file.bytes }
      : { kind: "photo", uri, width: file.width, height: file.height, bytes: file.bytes };
  });
}

function toLocal(owner: string, entry: LibraryEntry): LocalMedia {
  return {
    context: { url: entry.url, platform: entry.platform, creatorHandle: entry.creatorHandle },
    items: localItems(new Directory(ownerDir(owner), entry.id), entry.files),
    origin: "kept",
    entryId: entry.id,
  };
}

/** Retire des entrées (et leurs dossiers) de l'index en mémoire. */
function dropEntries(index: LibraryIndex, ids: readonly string[]): LibraryIndex {
  if (ids.length === 0) return index;
  const folder = ownerDir(index.owner);
  for (const id of ids) deleteChild(folder, id);
  const gone = new Set(ids);
  return { ...index, entries: index.entries.filter((entry) => !gone.has(entry.id)) };
}

function freeBytes(): number | null {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
}

// ---- Retrouver ----

/** La publication déjà gardée pour ce lien (fichiers présents et entiers), ou
 * null. Elle s'ouvre alors sans réseau ; sa date de dernière ouverture est
 * mise à jour. Une entrée abîmée ou expirée est retirée. */
export async function findKept(userId: string, url: string): Promise<LocalMedia | null> {
  const owner = ownerFolder(userId);
  const link = libraryKey(url);
  // Build 9 (traces) : plus aucun fichier gardé n'est rouvert.
  if (!enabled || MOMENT_TRACES || !owner || !link) return null;
  try {
    return await serial(async () => {
      let index = readIndex(owner);
      const entry = index.entries.find((other) => other.key === link.key);
      if (!entry) return null;
      if (isExpired(entry, Date.now()) || !intact(owner, entry)) {
        writeIndex(dropEntries(index, [entry.id]));
        notify();
        return null;
      }
      const opened = { ...entry, lastOpenedAt: Date.now() };
      index = { ...index, entries: index.entries.map((other) => (other.id === entry.id ? opened : other)) };
      writeIndex(index);
      onScreen = entry.id;
      notify();
      return toLocal(owner, opened);
    });
  } catch {
    return null;
  }
}

/** La publication et le moment d'une recherche faite sur un média gardé
 * (« Une autre pièce de cette vidéo »), ou null (expirée, retirée, abîmée,
 * autre téléphone, site). Ne change rien, sauf retirer une entrée abîmée. */
export async function mediaForSearch(userId: string, searchId: string): Promise<{ media: LocalMedia; seconds: number | null; itemIndex: number } | null> {
  const owner = ownerFolder(userId);
  // Build 9 (traces) : « Une autre pièce » passe par traceForSearch, sans fichier.
  if (!enabled || MOMENT_TRACES || !owner || !searchId) return null;
  try {
    return await serial(async () => {
      const index = readIndex(owner);
      for (const entry of index.entries) {
        const moment = momentFor(entry, searchId);
        if (!moment) continue;
        if (isExpired(entry, Date.now())) return null;
        if (!intact(owner, entry)) {
          writeIndex(dropEntries(index, [entry.id]));
          notify();
          return null;
        }
        return { media: toLocal(owner, entry), seconds: moment.seconds, itemIndex: moment.itemIndex };
      }
      return null;
    });
  } catch {
    return null;
  }
}

/** « Mes vidéos » : les publications gardées et visibles (jamais une expirée,
 * jamais une sans affiche), la plus récemment ouverte d'abord. */
export async function listKept(userId: string | null | undefined): Promise<KeptMedia[]> {
  if (MOMENT_TRACES) return listTraces(userId);
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return [];
  try {
    return await serial(async () => {
      const index = readIndex(owner);
      const folder = ownerDir(owner);
      return visibleEntries(index.entries, Date.now()).flatMap((entry) => {
        const entryFolder = new Directory(folder, entry.id);
        if (sizeOf(entryFolder, POSTER_FILE) !== entry.poster.bytes) return [];
        return [keptView(entry, new File(entryFolder, POSTER_FILE).uri)];
      });
    });
  } catch {
    return [];
  }
}

// ---- Télécharger ----

type Flight = { key: string; promise: Promise<ImportMediaResult>; controller: AbortController; callers: number; progress: Set<(fraction: number | null) => void>; last: number | null | undefined };
const flights = new Map<string, Flight>();

/** Télécharge TOUS les éléments d'une publication sur le téléphone, puis la
 * garde dans « Mes vidéos » si les plafonds le permettent (`entryId`) ; sinon
 * elle sert pour la séance (`entryId: null`) et part au ménage suivant.
 * Jamais deux téléchargements du même lien à la fois : le second rejoint le
 * premier. Échec : `too_large` (élément trop lourd), `unreadable` (vide,
 * incomplet, pas le type attendu), `unreachable` (coupure, erreur),
 * `cancelled` (signal ; le dossier partiel est effacé) — le lecteur officiel
 * prend alors le relais. */
export async function importMedia(userId: string, remote: RemoteMedia, opts: ImportMediaOptions = {}): Promise<ImportMediaResult> {
  if (!enabled) return { ok: false, reason: "no_media" };
  const refused = checkRemote(remote);
  if (refused) return { ok: false, reason: refused };
  const owner = ownerFolder(userId);
  if (!owner) return { ok: false, reason: "no_media" };
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  const link = libraryKey(remote.context.url);
  if (link) {
    const kept = await findKept(userId, remote.context.url);
    if (kept) return { ok: true, media: kept };
  }
  // Annulé pendant la recherche dans « Mes vidéos » : ne rejoint ni ne lance rien.
  if (opts.signal?.aborted) return { ok: false, reason: "cancelled" };
  const flightKey = `${owner}|${link?.key ?? remote.context.url}`;
  let flight = flights.get(flightKey);
  if (!flight) {
    const controller = new AbortController();
    const created: Flight = { key: flightKey, controller, callers: 0, progress: new Set(), last: undefined, promise: Promise.resolve({ ok: false, reason: "cancelled" }) };
    created.promise = runImport(owner, remote, controller.signal, (fraction) => {
      created.last = fraction;
      for (const listener of created.progress) listener(fraction);
    }).finally(() => {
      if (flights.get(flightKey) === created) flights.delete(flightKey);
    });
    flights.set(flightKey, created);
    flight = created;
  }
  return joinFlight(flight, opts);
}

function joinFlight(flight: Flight, opts: ImportMediaOptions): Promise<ImportMediaResult> {
  flight.callers += 1;
  const onProgress = opts.onProgress;
  if (onProgress) {
    flight.progress.add(onProgress);
    if (flight.last !== undefined) onProgress(flight.last);
  }
  return new Promise<ImportMediaResult>((resolve) => {
    let settled = false;
    const leave = () => {
      if (onProgress) flight.progress.delete(onProgress);
      opts.signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      leave();
      flight.callers -= 1;
      // Le dernier qui attendait s'en va : le téléchargement s'arrête, et un
      // nouvel import du même lien en lance un neuf au lieu de rejoindre celui-ci.
      if (flight.callers <= 0) {
        flight.controller.abort();
        if (flights.get(flight.key) === flight) flights.delete(flight.key);
      }
      resolve({ ok: false, reason: "cancelled" });
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    void flight.promise.then((result) => {
      if (settled) return;
      settled = true;
      leave();
      resolve(result);
    });
  });
}

type ItemState = { done: boolean; written: number; total: number | null };

async function runImport(owner: string, remote: RemoteMedia, signal: AbortSignal, emit: (fraction: number | null) => void): Promise<ImportMediaResult> {
  const parent = ownerDir(owner);
  const partialName = randomName(PARTIAL_PREFIX);
  liveFolders.add(partialName);
  const partial = new Directory(parent, partialName);
  const inner = new AbortController();
  const stop = () => inner.abort();
  signal.addEventListener("abort", stop, { once: true });
  let failure: MediaFailure | null = null;
  const fail = (reason: MediaFailure) => {
    if (!failure) failure = reason;
    inner.abort();
  };
  const states: ItemState[] = remote.items.map(() => ({ done: false, written: 0, total: null }));
  const files: (LibraryFile | null)[] = remote.items.map(() => null);
  const report = () => emit(overallProgress(states));
  try {
    partial.create({ intermediates: true, idempotent: true });
    report();
    let next = 0;
    const worker = async () => {
      while (next < remote.items.length && !inner.signal.aborted) {
        const at = next++;
        const item = remote.items[at]!;
        const state = states[at]!;
        const target = new File(partial, `element-${at + 1}`);
        try {
          await File.downloadFileAsync(item.url, target, {
            headers: item.headers,
            idempotent: true,
            signal: inner.signal,
            onProgress: ({ bytesWritten, totalBytes }) => {
              state.written = bytesWritten;
              state.total = totalBytes > 0 ? totalBytes : null;
              if (itemTooLarge(state.total) || itemTooLarge(bytesWritten)) fail("too_large");
              else report();
            },
          });
        } catch {
          // Jamais l'erreur elle-même plus loin : elle peut contenir l'adresse.
          fail(signal.aborted ? "cancelled" : "unreachable");
          return;
        }
        const bytes = sizeOf(partial, target.name);
        if (bytes === null || bytes <= 0) return fail("unreadable");
        if (itemTooLarge(bytes)) return fail("too_large");
        if (state.total !== null && bytes !== state.total) return fail("unreadable");
        let head: Uint8Array;
        try {
          const handle = target.open();
          try {
            head = handle.readBytes(16);
          } finally {
            handle.close();
          }
        } catch {
          return fail("unreadable");
        }
        const sniffed = sniffType(head);
        if (!sniffed || !typeMatches(item.kind, sniffed)) return fail("unreadable");
        const name = itemFileName(at, item.kind, sniffed);
        target.rename(name);
        files[at] = {
          name,
          kind: item.kind,
          bytes,
          width: item.width,
          height: item.height,
          durationSeconds: item.kind === "video" ? item.durationSeconds : null,
        };
        state.done = true;
        state.written = bytes;
        state.total = bytes;
        report();
      }
    };
    await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, remote.items.length) }, worker));
    if (signal.aborted) failure = "cancelled";
    if (failure || files.some((file) => file === null)) throw new Error("import_failed");
    const complete = files as LibraryFile[];
    // L'affiche : faite sur le téléphone ; une vidéo qui ne s'ouvre pas ne sera pas gardée.
    let posterBytes = 0;
    try {
      const first = complete[0]!;
      posterBytes = await makePoster(
        { kind: first.kind, uri: new File(partial, first.name).uri, width: first.width, height: first.height },
        new File(partial, POSTER_FILE)
      );
    } catch {
      posterBytes = 0;
    }
    if (signal.aborted) {
      failure = "cancelled";
      throw new Error("import_cancelled");
    }
    return await serial(() => settle(owner, remote, partialName, complete, posterBytes));
  } catch {
    deleteChild(parent, partialName);
    liveFolders.delete(partialName);
    return { ok: false, reason: failure ?? "unreachable" };
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** Le téléchargement est complet : garder (entrée de « Mes vidéos »), ou servir pour la séance. */
async function settle(owner: string, remote: RemoteMedia, partialName: string, files: LibraryFile[], posterBytes: number): Promise<ImportMediaResult> {
  const parent = ownerDir(owner);
  const link = libraryKey(remote.context.url);
  const filesBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const now = Date.now();
  let index = readIndex(owner);
  // Le même lien déjà là (gardé entre-temps) : l'ancienne entrée laisse la place à la nouvelle.
  const same = link ? index.entries.find((entry) => entry.key === link.key) : undefined;
  if (same) index = dropEntries(index, [same.id]);
  // Build 9 (traces) : plus rien n'est gardé (la publication sert pour la séance, puis part au ménage suivant).
  const plan: ReturnType<typeof planKeep> =
    link && posterBytes > 0 && !MOMENT_TRACES
      ? planKeep({ entries: index.entries, candidateBytes: filesBytes + posterBytes, freeBytes: freeBytes(), now, protectedIds: onScreen ? [onScreen] : [] })
      : { keep: false, evict: [], reason: "no_key" };
  const evictedExpired = index.entries.filter((entry) => plan.evict.includes(entry.id) && isExpired(entry, now)).length;
  const evictedForSpace = plan.evict.length - evictedExpired;
  if (plan.keep && link) {
    const id = randomName(ENTRY_PREFIX);
    new Directory(parent, partialName).rename(id);
    liveFolders.delete(partialName);
    const entry: LibraryEntry = {
      id,
      key: link.key,
      url: link.url,
      platform: link.platform,
      creatorHandle: remote.context.creatorHandle ?? link.creatorHandle,
      files,
      poster: { name: POSTER_FILE, bytes: posterBytes },
      bytes: filesBytes + posterBytes,
      importedAt: now,
      lastOpenedAt: now,
      moments: [],
    };
    index = dropEntries(index, plan.evict);
    index = { ...index, entries: [...index.entries, entry] };
    writeIndex(index);
    onScreen = id;
    notify();
    track("library_kept", { kind: libraryKind(files), link_platform: link.platform });
    if (evictedExpired > 0) track("library_removed", { how: "expired" });
    if (evictedForSpace > 0) track("library_removed", { how: "space" });
    return { ok: true, media: { context: remote.context, items: localItems(new Directory(parent, id), files), origin: remote.origin, entryId: id } };
  }
  // Pas gardée : elle sert pour la séance (dossier « seance-… »). Une seule
  // séance à la fois : la précédente part ; « tout retirer » et le ménage de
  // la visite suivante emportent celle-ci.
  const sessionName = randomName(SESSION_PREFIX);
  new Directory(parent, partialName).rename(sessionName);
  liveFolders.delete(partialName);
  if (currentSession) deleteChild(ownerDir(currentSession.owner), currentSession.name);
  currentSession = { owner, name: sessionName };
  if (plan.evict.length > 0) {
    writeIndex(dropEntries(index, plan.evict));
    notify();
    if (evictedExpired > 0) track("library_removed", { how: "expired" });
  } else if (same) {
    writeIndex(index);
    notify();
  }
  if (!plan.keep && (plan.reason === "too_big" || plan.reason === "low_space")) track("library_not_kept", { reason: plan.reason });
  return { ok: true, media: { context: remote.context, items: localItems(new Directory(parent, sessionName), files), origin: remote.origin, entryId: null } };
}

// ---- Les moments ----

/** Note le moment d'une recherche faite sur une publication gardée (secondes, ou numéro de photo). */
export async function recordMoment(userId: string, entryId: string | null, moment: MomentInput): Promise<void> {
  const owner = ownerFolder(userId);
  // Build 9 (traces) : le moment passe par recordTrace (lib/use-moment-trace.ts).
  if (!enabled || MOMENT_TRACES || !owner || !entryId) return;
  try {
    await serial(async () => {
      const index = readIndex(owner);
      const entry = index.entries.find((other) => other.id === entryId);
      if (!entry) return;
      const normalized = normalizeMoment(moment, entry.files.length, Date.now());
      if (!normalized) return;
      const updated = addMoment(entry, normalized);
      writeIndex({ ...index, entries: index.entries.map((other) => (other.id === entryId ? updated : other)) });
      notify();
    });
  } catch {
    // Rien de grave : le lien « Une autre pièce » ne s'affichera simplement pas pour cette recherche.
  }
}

// ---- Retirer ----

/** « Retirer de Mes vidéos » (appui long) : la publication part ; l'historique reste. */
export async function remove(userId: string, entryId: string): Promise<void> {
  if (MOMENT_TRACES) return removeTrace(userId, entryId);
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  await serial(async () => {
    const index = readIndex(owner);
    if (!index.entries.some((entry) => entry.id === entryId)) return;
    writeIndex(dropEntries(index, [entryId]));
    if (onScreen === entryId) onScreen = null;
    track("library_removed", { how: "one" });
  });
  notify();
}

/** Tout « Mes vidéos » du compte part : Réglages (`all`) ou « Effacer l'historique » (`history`). */
export async function removeAll(userId: string, how: "all" | "history" = "all"): Promise<void> {
  if (MOMENT_TRACES) return removeAllTraces(userId, how);
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  await serial(async () => {
    const folder = ownerDir(owner);
    const had = readIndex(owner).entries.length > 0;
    // Tout part, séance comprise (aucun des deux effacements ne se fait
    // depuis le lecteur) ; seuls les téléchargements en cours restent.
    for (const name of childNames(folder)) if (!liveFolders.has(name)) deleteChild(folder, name);
    if (currentSession?.owner === owner) currentSession = null;
    onScreen = null;
    if (had) track("library_removed", { how });
  });
  notify();
}

/** Une recherche effacée (après la réponse « fait » du serveur) : son moment
 * part, et la publication si elle n'en a plus aucun autre. */
export async function forgetSearch(userId: string, searchId: string): Promise<void> {
  if (MOMENT_TRACES) return forgetTrace(userId, searchId);
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  let changed = false;
  await serial(async () => {
    const index = readIndex(owner);
    const plan = forgetSearchPlan(index, searchId);
    if (!plan.changed) return;
    changed = true;
    writeIndex(dropEntries(plan.index, plan.removedEntryIds));
    if (plan.removedEntryIds.length > 0) track("library_removed", { how: "history" });
  });
  if (changed) notify();
}

/** Un seul compte sur le téléphone : tout dossier de `mes-videos/` qui n'est
 * pas celui du compte connecté est effacé (tous, si personne : déconnexion,
 * session fermée ailleurs, compte supprimé). */
export async function keepOnlyOwner(userId: string | null): Promise<void> {
  if (!enabled) return;
  if (MOMENT_TRACES) return keepOnlyTraceOwner(userId);
  const owner = ownerFolder(userId);
  await serial(async () => {
    const root = rootDir();
    const strangers = strangerFolders(childNames(root), owner);
    for (const name of strangers) deleteChild(root, name);
    if (strangers.length > 0) {
      onScreen = null;
      if (!owner) liveFolders.clear();
      if (currentSession && currentSession.owner !== owner) currentSession = null;
    }
  });
  notify();
}

/** Le ménage, une fois par visite (après le premier affichage de l'accueil) :
 * expirées, abîmées, au-delà des plafonds, dossiers sans entrée (partiels,
 * séances précédentes), dossiers d'autres comptes. */
export async function sweep(userId: string): Promise<void> {
  if (MOMENT_TRACES) return sweepTraces(userId);
  const owner = ownerFolder(userId);
  if (!enabled || !owner || sweptFor === owner) return;
  sweptFor = owner;
  try {
    await keepOnlyOwner(owner);
    let changed = false;
    await serial(async () => {
      const folder = ownerDir(owner);
      if (!folder.exists) return;
      const index = readIndex(owner);
      // Protégés : les téléchargements en cours et la seule séance servie.
      const live = new Set(liveFolders);
      if (currentSession?.owner === owner) live.add(currentSession.name);
      const plan = planSweep({ entries: index.entries, now: Date.now(), intact: (entry) => intact(owner, entry), folders: childNames(folder), liveFolders: live });
      for (const name of plan.removedFolders) deleteChild(folder, name);
      if (plan.removedEntryIds.length > 0) {
        writeIndex(dropEntries(index, plan.removedEntryIds));
        changed = true;
      }
      if (plan.reasons.expired > 0) track("library_removed", { how: "expired" });
      if (plan.reasons.space > 0) track("library_removed", { how: "space" });
    });
    if (changed) notify();
  } catch {
    // Ménage refait à la prochaine visite.
    sweptFor = null;
  }
}

// ==== Build 9 (lot « traces ») : le magasin des traces, sans aucun fichier de la plateforme ====
//
// Où : `Paths.cache/mes-videos-traces/<identifiant du compte>/` — un `index.json` (écrit comme celui des builds 7-8 :
// index.tmp puis remplacement, une écriture à la fois) et les copies des moments spottés (`moment-….jpg`), une par
// recherche faite dans un lecteur, copiées depuis l'image sur laquelle la personne a entouré (prise sur le téléphone,
// jamais téléchargée). Caches d'iOS : jamais dans la sauvegarde iCloud ; iOS peut les vider s'il manque de place.
// Règles (30 jours, plafonds, ménage, affiche) : media-library-rules.ts, pures et testées.
// Vie privée : comme les builds 7-8 — un dossier par compte, tout autre dossier effacé à chaque changement de session,
// tout retiré à la déconnexion et par « Effacer l'historique », la trace d'une recherche effacée part avec elle ;
// rien n'est envoyé à notre serveur ; aucune adresse de média n'existe ici (seul le lien public de la publication).
// Au premier passage (par compte et par lancement), les publications gardées par les builds 7-8 deviennent des traces
// (lien, moments) et TOUS leurs fichiers sont effacés (le dossier `mes-videos/` entier, de tous les comptes).

/** Le dernier compte dit par keepOnlyOwner (undefined avant le premier appel) : rien n'est écrit pour un autre. */
let traceOwner: string | null | undefined;
/** La migration des builds 7-8 : une fois par compte et par lancement. */
let migratedFor: string | null = null;
/** Le ménage des traces : une fois par visite et par compte. */
let tracesSweptFor: string | null = null;

function traceRoot(): Directory {
  return new Directory(Paths.cache, TRACE_FOLDER);
}

function traceDir(owner: string): Directory {
  return new Directory(traceRoot(), owner);
}

/** Écrire pour ce compte ? Jamais après la déconnexion ni pour un autre compte que celui de la session. */
function mayWriteFor(owner: string): boolean {
  return traceOwner === undefined || traceOwner === owner;
}

/** L'index des traces du compte. Illisible, d'une autre version ou d'un autre compte : on repart de rien, et le
 * dossier est vidé (aucune image sans trace ne reste). index.json absent mais index.tmp lisible : il est repris. */
function readTraceIndex(owner: string): TraceIndex {
  const folder = traceDir(owner);
  let raw: string | null = null;
  try {
    const file = new File(folder, INDEX_FILE);
    raw = file.exists ? file.textSync() : null;
  } catch {
    raw = "";
  }
  if (raw === null) {
    try {
      const temp = new File(folder, INDEX_TEMP_FILE);
      if (temp.exists) {
        const recovered = parseTraceIndex(temp.textSync() || "", owner);
        if (recovered) {
          temp.moveSync(new File(folder, INDEX_FILE), { overwrite: true });
          return recovered;
        }
        temp.delete();
      }
    } catch {
      // Rien à reprendre.
    }
  }
  const index = parseTraceIndex(raw, owner);
  if (index) return index;
  for (const name of childNames(folder)) deleteChild(folder, name);
  return emptyTraceIndex(owner);
}

function writeTraceIndex(index: TraceIndex): void {
  const folder = traceDir(index.owner);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const temp = new File(folder, INDEX_TEMP_FILE);
  temp.write(serializeTraceIndex(index));
  temp.moveSync(new File(folder, INDEX_FILE), { overwrite: true });
}

function dropImages(owner: string, names: readonly string[]): void {
  const folder = traceDir(owner);
  for (const name of names) deleteChild(folder, name);
}

/** Les builds 7-8 : leurs entrées deviennent des traces, puis tous leurs fichiers sont effacés. Dans la file. */
function migrateLegacy(owner: string): void {
  if (migratedFor === owner) return;
  const root = rootDir();
  if (root.exists) {
    const incoming = tracesFromLegacy(readIndex(owner), Date.now());
    if (incoming.length > 0 && mayWriteFor(owner)) {
      const merged = mergeTraces(readTraceIndex(owner), incoming, Date.now());
      writeTraceIndex(merged.index);
      dropImages(owner, merged.dropped);
    }
    // Tout part (fichiers, affiches, séances, autres comptes), sauf un téléchargement encore en cours (le lot
    // « branchement » retire le téléchargement : il n'y en a plus) ; un reste repart au passage suivant.
    for (const folder of childNames(root)) {
      const dir = new Directory(root, folder);
      for (const name of childNames(dir)) if (!liveFolders.has(name)) deleteChild(dir, name);
      if (childNames(dir).length === 0) deleteChild(root, folder);
    }
    currentSession = null;
    onScreen = null;
    if (childNames(root).length === 0) deleteChild(Paths.cache, LIBRARY_FOLDER);
    else return;
  }
  migratedFor = owner;
}

/** Assez de place pour copier `bytes` : le téléphone garderait au moins MOMENT_MIN_FREE_BYTES (200 Mo) libres. */
function roomForMomentCopy(bytes: number): boolean {
  const free = freeBytes();
  return typeof free === "number" && Number.isFinite(free) && free - bytes >= MOMENT_MIN_FREE_BYTES;
}

/** La copie du moment, faite TOUT DE SUITE (l'image cherchée peut être effacée à « Fermer ») dans le dossier du
 * compte : une copie, jamais un déplacement (l'image reste au lecteur). Pas de copie si l'image manque, dépasse 20 Mo,
 * ou si le téléphone garderait moins de 200 Mo libres : la trace est gardée sans image. */
function copyMomentImage(owner: string, uri: string | null | undefined, size: { width: number; height: number } | null | undefined): TraceImage | null {
  if (!uri) return null;
  const folder = traceDir(owner);
  let name: string | null = null;
  try {
    const source = new File(uri);
    if (!source.exists) return null;
    const bytes = source.size;
    if (!(bytes > 0) || bytes > MOMENT_IMAGE_MAX_BYTES) return null;
    if (!roomForMomentCopy(bytes)) return null;
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    name = `${randomName(MOMENT_IMAGE_PREFIX)}.${momentExtension(source.name)}`;
    source.copySync(new File(folder, name));
    if (sizeOf(folder, name) !== bytes) throw new Error("copy_incomplete");
    const width = size && size.width > 0 ? Math.round(size.width) : null;
    const height = size && size.height > 0 ? Math.round(size.height) : null;
    return { name, bytes, width, height };
  } catch {
    if (name) deleteChild(folder, name);
    return null;
  }
}

/** Build 9 : la trace d'une recherche faite dans un lecteur — le lien, l'instant au dixième, l'élément, la photo de
 * boutique de la première pièce trouvée et la copie du moment spotté. Rien hors de l'app iPhone, interrupteur éteint,
 * lien non reconnu ou compte qui n'est plus celui de la session. Ne lève jamais. */
export async function recordTrace(userId: string, input: TraceInput): Promise<void> {
  const owner = ownerFolder(userId);
  const link = libraryKey(input.url);
  if (!enabled || !MOMENT_TRACES || !owner || !link || typeof input.searchId !== "string" || input.searchId.length === 0 || input.searchId.length > 64) return;
  if (!mayWriteFor(owner)) return;
  const image = copyMomentImage(owner, input.imageUri, input.imageSize);
  try {
    await serial(async () => {
      if (!mayWriteFor(owner)) {
        if (image) dropImages(owner, [image.name]);
        return;
      }
      migrateLegacy(owner);
      const now = Date.now();
      const rawIndex = input.itemIndex ?? 0;
      const itemIndex = Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : 0;
      const plan = addTraceMoment(
        readTraceIndex(owner),
        {
          link,
          kind: traceKind(link.url, itemIndex, input.kind),
          creatorHandle: input.creatorHandle && /^[A-Za-z0-9._]{1,40}$/.test(input.creatorHandle) ? input.creatorHandle : null,
          moment: { searchId: input.searchId, itemIndex, seconds: traceSeconds(input.seconds), searchedAt: now, image, pieceImage: input.pieceImage ?? null },
        },
        now
      );
      writeTraceIndex(plan.index);
      dropImages(owner, plan.dropped);
    });
    notify();
  } catch {
    // La trace n'a pas pu être écrite : « Une autre pièce » ne s'affichera pas pour cette recherche ; une copie
    // restée sans trace part au ménage suivant.
  }
}

/** Pour le lecteur qui rouvre : une copie JETABLE de la copie gardée du moment, rangée avec les images posées du
 * lecteur (`lecteur-instantane/`, nommée comme elles) — effacée comme toute image posée (« Fermer », image suivante,
 * brouillon abandonné) et, sinon, au lancement suivant (lib/player-snapshot-files.ts). L'adresse du fichier gardé
 * n'est jamais donnée : l'effacer (ou la déplacer) ne touche ni l'affiche de « Mes vidéos » ni la réouverture
 * suivante. null : copie impossible (place, fichier) — le lecteur s'ouvre alors sans image, comme un lien partagé. */
function disposableMomentCopy(folder: Directory, image: TraceImage): MomentTrace["image"] {
  let copy: File | null = null;
  try {
    if (!roomForMomentCopy(image.bytes)) return null;
    const target = new Directory(Paths.cache, PLAYER_SNAPSHOT_FOLDER);
    if (!target.exists) target.create({ intermediates: true, idempotent: true });
    copy = new File(target, `${randomName(`${PLAYER_SNAPSHOT_FOLDER}-`)}.${momentExtension(image.name)}`);
    new File(folder, image.name).copySync(copy);
    if (copy.size !== image.bytes) throw new Error("copy_incomplete");
    return { uri: copy.uri, width: image.width, height: image.height };
  } catch {
    try {
      if (copy?.exists) copy.delete();
    } catch {
      // Déjà effacée.
    }
    return null;
  }
}

/** « Une autre pièce de cette vidéo » : la trace d'une recherche (moins de 30 jours) — lien, instant, élément. `opened`
 * (le lecteur qui rouvre, useTraceStart) : la publication devient la plus récente de « Mes vidéos », et `image` est une
 * copie jetable du moment (disposableMomentCopy) si la copie gardée est encore là, entière ; sans `opened`, `image`
 * est toujours null (rien à effacer, aucune copie faite). null : aucune trace (autre téléphone, réinstallation,
 * effacée, expirée, site). */
export async function traceForSearch(userId: string, searchId: string, options: { opened?: boolean } = {}): Promise<MomentTrace | null> {
  const owner = ownerFolder(userId);
  if (!enabled || !MOMENT_TRACES || !owner || !searchId) return null;
  try {
    return await serial(async () => {
      migrateLegacy(owner);
      const index = readTraceIndex(owner);
      const found = findTrace(index, searchId, Date.now());
      if (!found) return null;
      if (options.opened && mayWriteFor(owner)) writeTraceIndex(touchTrace(index, found.entry.key, Date.now()));
      const folder = traceDir(owner);
      const kept = options.opened && found.moment.image && sizeOf(folder, found.moment.image.name) === found.moment.image.bytes ? found.moment.image : null;
      return {
        url: found.entry.url,
        platform: found.entry.platform,
        creatorHandle: found.entry.creatorHandle,
        kind: found.entry.kind,
        searchId,
        seconds: found.moment.seconds,
        itemIndex: found.moment.itemIndex,
        image: kept ? disposableMomentCopy(folder, kept) : null,
      };
    });
  } catch {
    return null;
  }
}

/** « Mes vidéos » en traces : les publications visibles, la plus récemment ouverte d'abord ; l'affiche est la copie du
 * moment si elle est là, entière (sinon la photo de boutique, sinon la marque : traceView). */
async function listTraces(userId: string | null | undefined): Promise<KeptMedia[]> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return [];
  try {
    return await serial(async () => {
      migrateLegacy(owner);
      const folder = traceDir(owner);
      return visibleTraceEntries(readTraceIndex(owner).entries, Date.now()).map((entry) =>
        traceView(entry, (image) => (sizeOf(folder, image.name) === image.bytes ? new File(folder, image.name).uri : null))
      );
    });
  } catch {
    return [];
  }
}

async function removeTrace(userId: string, key: string): Promise<void> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  await serial(async () => {
    const plan = removeTraceEntry(readTraceIndex(owner), key);
    if (!plan.changed) return;
    writeTraceIndex(plan.index);
    dropImages(owner, plan.dropped);
    track("library_removed", { how: "one" });
  });
  notify();
}

async function removeAllTraces(userId: string, how: "all" | "history"): Promise<void> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  savedMoment = null;
  await serial(async () => {
    const folder = traceDir(owner);
    const had = readTraceIndex(owner).entries.length > 0;
    for (const name of childNames(folder)) deleteChild(folder, name);
    // Ce qui resterait des builds 7-8 pour ce compte part aussi.
    const legacy = ownerDir(owner);
    for (const name of childNames(legacy)) if (!liveFolders.has(name)) deleteChild(legacy, name);
    if (had) track("library_removed", { how });
  });
  notify();
}

async function forgetTrace(userId: string, searchId: string): Promise<void> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return;
  let changed = false;
  await serial(async () => {
    migrateLegacy(owner);
    const index = readTraceIndex(owner);
    const plan = forgetTraceSearch(index, searchId);
    if (!plan.changed) return;
    changed = true;
    writeTraceIndex(plan.index);
    dropImages(owner, plan.dropped);
    if (plan.index.entries.length < index.entries.length) track("library_removed", { how: "history" });
  });
  if (changed) notify();
}

/** Un seul compte sur le téléphone : tout dossier des traces (et des builds 7-8) qui n'est pas celui du compte
 * connecté est effacé (tous, si personne : déconnexion, session fermée ailleurs, compte supprimé). */
async function keepOnlyTraceOwner(userId: string | null): Promise<void> {
  const owner = ownerFolder(userId);
  traceOwner = owner;
  if (!owner) savedMoment = null;
  await serial(async () => {
    for (const root of [traceRoot(), rootDir()]) {
      for (const name of strangerFolders(childNames(root), owner)) deleteChild(root, name);
    }
    if (!owner) {
      liveFolders.clear();
      currentSession = null;
      onScreen = null;
      migratedFor = null;
      tracesSweptFor = null;
    }
  });
  notify();
}

/** Le ménage des traces, une fois par visite (après le premier affichage de l'accueil) : migration des builds 7-8,
 * moments et entrées expirés, plafonds, images absentes ou abîmées, fichiers sans trace, dossiers d'autres comptes. */
async function sweepTraces(userId: string): Promise<void> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner || tracesSweptFor === owner) return;
  tracesSweptFor = owner;
  try {
    await keepOnlyTraceOwner(owner);
    let changed = false;
    await serial(async () => {
      migrateLegacy(owner);
      const folder = traceDir(owner);
      if (!folder.exists) return;
      const files = childNames(folder);
      const plan = planTraceSweep({ index: readTraceIndex(owner), now: Date.now(), files, sizeOf: (name) => sizeOf(folder, name) });
      dropImages(owner, plan.removeFiles);
      if (plan.changed) {
        writeTraceIndex(plan.index);
        changed = true;
      }
    });
    if (changed) notify();
  } catch {
    // Ménage refait à la prochaine visite.
    tracesSweptFor = null;
  }
}

/** Le lien « Une autre pièce de cette vidéo » des résultats (components/another-piece-link.tsx) : ce qu'il faut pour
 * l'afficher et le toucher, par les traces (build 9) ou par les publications gardées (builds 7-8). */
export async function anotherPieceFor(userId: string, searchId: string): Promise<{ url: string; platform: VideoPlatform; kind: LibraryKind } | null> {
  if (MOMENT_TRACES) {
    const trace = await traceForSearch(userId, searchId);
    return trace ? { url: trace.url, platform: trace.platform, kind: trace.kind } : null;
  }
  const kept = await mediaForSearch(userId, searchId);
  return kept ? { url: kept.media.context.url, platform: kept.media.context.platform, kind: libraryKind(kept.media.items) } : null;
}

// ---- L'image du moment donnée au lancement de la recherche ----

/** Le lecteur peut dire, au lancement de la recherche, quelle image garder comme copie du moment (l'image posée sur
 * laquelle la personne a entouré) et à quel instant (lot « capture » : PlayerCapture). Sans cet appel, la trace prend
 * l'image cherchée du brouillon (la même image entière, jamais recadrée). Liée à SA recherche (`searchId`, rendu par
 * freshSearchId au lancement) : seule la recherche montrée qui porte ce numéro la prend ; une recherche annulée ou
 * jamais montrée ne la laisse jamais à la suivante. Une seule à la fois ; oubliée au bout de SAVED_MOMENT_MAX_AGE_MS,
 * à la déconnexion et par « Effacer l'historique » / « Vider Mes vidéos ». Rien n'est copié ici : la copie se fait
 * quand la recherche est montrée (recordTrace). */
export const SAVED_MOMENT_MAX_AGE_MS = 10 * 60 * 1000;
export interface SavedMomentImage {
  uri: string;
  seconds?: number | null;
  itemIndex?: number;
  width?: number | null;
  height?: number | null;
}
let savedMoment: (SavedMomentImage & { searchId: string; at: number }) | null = null;

export function saveMomentImage(uri: string, moment: Omit<SavedMomentImage, "uri"> & { searchId: string }): void {
  const valid = typeof uri === "string" && uri.length > 0 && typeof moment?.searchId === "string" && moment.searchId.length > 0;
  savedMoment = valid ? { ...moment, uri, at: Date.now() } : null;
}

/** Rend l'image donnée au lancement de la recherche `searchId`, si elle est récente ; sinon null. La case est vidée
 * dans tous les cas (une image d'une autre recherche ne sert plus à rien). */
export function takeSavedMomentImage(searchId: string, now: number = Date.now()): SavedMomentImage | null {
  const saved = savedMoment;
  savedMoment = null;
  if (!saved || saved.searchId !== searchId || now - saved.at > SAVED_MOMENT_MAX_AGE_MS) return null;
  const { at: _at, searchId: _searchId, ...moment } = saved;
  return moment;
}
