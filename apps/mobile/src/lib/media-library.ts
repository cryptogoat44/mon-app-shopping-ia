// « Mes vidéos » sur le téléphone, App iPhone seulement : sur Android et le site, rien n'est gardé
// (media-library.web.ts pour le site).
//
// Build 9 (lot « traces », branché par le lot « branchement ») : ce module est le magasin des TRACES — plus AUCUN
// fichier de TikTok ni d'Instagram n'est gardé ni téléchargé (règle Apple 5.2.3). Par recherche faite dans le lecteur
// officiel, le téléphone garde le lien, l'instant au dixième, l'élément, et la copie du moment spotté (l'image sur
// laquelle la personne a entouré, prise sur le téléphone). Le téléchargement des builds 7 et 8 (obtenir, télécharger,
// garder les fichiers : importMedia, findKept, mediaForSearch, recordMoment) est RETIRÉ ; le build 8 reste dans
// l'historique git (c43dddf). Seule reste la lecture de l'ancien index (`mes-videos/<compte>/index.json`), pour la
// migration au premier passage : ses entrées deviennent des traces et tous ses fichiers sont effacés.
//
// Vie privée (la première règle du fondateur) : un dossier par compte, tout autre dossier effacé à chaque changement
// de session (keepOnlyOwner), tout retiré à la déconnexion et par « Effacer l'historique » (removeAll), la trace d'une
// recherche effacée part avec elle (forgetSearch). Rien ici n'appelle notre serveur ; rien ne quitte le téléphone.
import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import type { VideoPlatform } from "@monapp/shared-types";
import { PLAYER_SNAPSHOT_FOLDER } from "./player-snapshot-files";
import {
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
  ownPiecesOf,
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
  type OwnPiece,
  type TraceImage,
  type TraceIndex,
  type TraceInput,
  INDEX_TEMP_FILE,
  LIBRARY_FOLDER,
  emptyIndex,
  libraryKey,
  ownerFolder,
  parseIndex,
  strangerFolders,
  type KeptMedia,
  type LibraryIndex,
  type LibraryKind,
} from "./media-library-rules";
import { createSerialQueue } from "./push-forget";
import { track } from "./analytics";

export type { KeptMedia, MomentTrace, TraceInput } from "./media-library-rules";

/** « Mes vidéos » n'existe que dans l'app iPhone. */
const enabled = Platform.OS === "ios";

// Une écriture à la fois (index et dossiers), dans l'ordre demandé.
const serial = createSerialQueue();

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

/** L'ancien dossier des builds 7-8 (`mes-videos/`) : lu seulement pour la migration, puis effacé. */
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

/** L'ancien index du compte (builds 7-8), pour la migration. Illisible, d'une autre version ou d'un autre compte : vide
 * (le dossier entier est effacé par la migration de toute façon). */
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
  return parseIndex(raw, owner) ?? emptyIndex(owner);
}

/** index.json manque mais index.tmp est là (l'app arrêtée entre les deux temps du remplacement) : index.tmp, s'il est
 * lisible et de ce compte, est lu à sa place. */
function recoverIndex(folder: Directory, owner: string): LibraryIndex | null {
  try {
    const temp = new File(folder, INDEX_TEMP_FILE);
    if (!temp.exists) return null;
    const raw = temp.textSync();
    return raw ? parseIndex(raw, owner) : null;
  } catch {
    return null;
  }
}

function freeBytes(): number | null {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
}

// ---- Les fonctions publiques : toutes par les traces ----

/** « Mes vidéos » : les publications tracées et visibles, la plus récente d'abord. */
export async function listKept(userId: string | null | undefined): Promise<KeptMedia[]> {
  return listTraces(userId);
}

/** « Retirer de Mes vidéos » (appui long) : la publication part ; l'historique reste. */
export async function remove(userId: string, key: string): Promise<void> {
  return removeTrace(userId, key);
}

/** Tout « Mes vidéos » du compte part : Réglages (`all`) ou « Effacer l'historique » (`history`). */
export async function removeAll(userId: string, how: "all" | "history" = "all"): Promise<void> {
  return removeAllTraces(userId, how);
}

/** Une recherche effacée (après la réponse « fait » du serveur) : son moment part, et la publication si elle n'en a
 * plus aucun autre. */
export async function forgetSearch(userId: string, searchId: string): Promise<void> {
  return forgetTrace(userId, searchId);
}

/** Un seul compte sur le téléphone : tout dossier qui n'est pas celui du compte connecté est effacé (tous, si
 * personne : déconnexion, session fermée ailleurs, compte supprimé). */
export async function keepOnlyOwner(userId: string | null): Promise<void> {
  if (!enabled) return;
  return keepOnlyTraceOwner(userId);
}

/** Le ménage, une fois par visite (après le premier affichage de l'accueil). */
export async function sweep(userId: string): Promise<void> {
  return sweepTraces(userId);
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
    // Tout part (fichiers, affiches, séances, autres comptes : plus aucun téléchargement n'existe) ; un reste repart au
    // passage suivant.
    for (const folder of childNames(root)) {
      const dir = new Directory(root, folder);
      for (const name of childNames(dir)) deleteChild(dir, name);
      if (childNames(dir).length === 0) deleteChild(root, folder);
    }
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
 * boutique de la première pièce trouvée et la copie du moment spotté. Rien hors de l'app iPhone,
 * lien non reconnu ou compte qui n'est plus celui de la session. Ne lève jamais. */
export async function recordTrace(userId: string, input: TraceInput): Promise<void> {
  const owner = ownerFolder(userId);
  const link = libraryKey(input.url);
  if (!enabled || !owner || !link || typeof input.searchId !== "string" || input.searchId.length === 0 || input.searchId.length > 64) return;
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
  if (!enabled || !owner || !searchId) return null;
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

/** Ses pièces déjà spottées dans cette publication (lib/use-own-pieces.ts) : lues sur ce téléphone, pour ce compte. */
export async function ownPieces(userId: string, url: string): Promise<OwnPiece[]> {
  const owner = ownerFolder(userId);
  if (!enabled || !owner) return [];
  try {
    return await serial(async () => {
      migrateLegacy(owner);
      return ownPiecesOf(readTraceIndex(owner), url, Date.now());
    });
  } catch {
    return [];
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
    for (const name of childNames(legacy)) deleteChild(legacy, name);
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
 * l'afficher et le toucher, par la trace de la recherche. */
export async function anotherPieceFor(userId: string, searchId: string): Promise<{ url: string; platform: VideoPlatform; kind: LibraryKind } | null> {
  const trace = await traceForSearch(userId, searchId);
  return trace ? { url: trace.url, platform: trace.platform, kind: trace.kind } : null;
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
