// « Mes vidéos » (build 7, voie B, lot « garder ») : les règles PURES de la
// bibliothèque locale — ce qui est gardé, combien de temps, ce que le ménage
// retire, et les mots de chaque sorte de publication. Aucun accès au disque
// ni au réseau ici (media-library.ts fait les entrées et sorties) : tout est
// testé par vitest (tests/garder-mes-videos.test.ts). Imports relatifs.
//
// Décisions du fondateur (5 décembre 2026) : les vidéos et photos importées
// restent sur le téléphone 30 jours au plus, dans le dossier de cache (jamais
// sur nos serveurs, jamais dans la sauvegarde iCloud) ; « Effacer
// l'historique » et la déconnexion les retirent.
//
// Ce que l'index retient d'une publication : son lien PUBLIC (sans paramètre
// de suivi), sa plateforme, le pseudo du créateur, ses fichiers (noms et
// tailles), son affiche, les dates d'import et de dernière ouverture, et les
// moments où une pièce y a été cherchée (identifiant de la recherche). Jamais
// l'adresse d'un fichier sur Instagram, TikTok ou notre serveur (elle
// expire, et c'est une donnée de plus), jamais la pièce, la boutique ni le prix.
import { normalizeVideoLink, type VideoPlatform } from "@monapp/shared-types";
import { MEDIA_ITEM_MAX_BYTES, MEDIA_MAX_ITEMS, type LocalMedia, type MediaFailure, type RemoteMedia } from "./spot-media";

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 30 jours à partir de l'import (l'ouvrir ne prolonge pas). */
export const LIBRARY_TTL_MS = 30 * DAY_MS;
/** Au-delà, les publications ouvertes il y a le plus longtemps partent d'abord. */
export const LIBRARY_MAX_BYTES = 400 * MB;
export const LIBRARY_MAX_ENTRIES = 40;
/** Une publication plus lourde sert pour la séance, sans être gardée. */
export const ENTRY_MAX_BYTES = 100 * MB;
/** Rien n'est gardé si le téléphone aurait moins de place libre que ceci. */
export const MIN_FREE_BYTES = 2 * 1024 * MB;
/** Moments retenus par publication (les plus récents). */
export const ENTRY_MAX_MOMENTS = 50;
/** Téléchargements simultanés des éléments d'une publication. */
export const DOWNLOAD_CONCURRENCY = 4;

/** Le dossier de la bibliothèque, dans le cache de l'app. */
export const LIBRARY_FOLDER = "mes-videos";
export const INDEX_FILE = "index.json";
export const INDEX_TEMP_FILE = "index.tmp";
export const POSTER_FILE = "affiche.jpg";
/** Un téléchargement en cours (effacé s'il est interrompu). */
export const PARTIAL_PREFIX = "partiel-";
/** Une publication téléchargée mais pas gardée : elle sert pour la séance, puis part au ménage suivant. */
export const SESSION_PREFIX = "seance-";
/** Le dossier d'une publication gardée. */
export const ENTRY_PREFIX = "m_";
export const INDEX_VERSION = 1;

/** La sorte d'une publication, pour les mots (« cette vidéo », « cette photo », « ces photos »). */
export type LibraryKind = "video" | "photo" | "photos";

export interface LibraryFile {
  name: string;
  kind: "photo" | "video";
  bytes: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
}

/** Un moment cherché : l'élément (0 pour une vidéo seule) et, pour une vidéo, la seconde. */
export interface LibraryMoment {
  searchId: string;
  itemIndex: number;
  seconds: number | null;
  searchedAt: number;
}

export interface LibraryEntry {
  id: string;
  /** « plateforme:clé » (normalizeVideoLink) : le même lien n'est gardé qu'une fois. */
  key: string;
  /** L'adresse publique de la publication, sans paramètre de suivi. */
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
  files: LibraryFile[];
  poster: { name: string; bytes: number };
  /** Fichiers et affiche. */
  bytes: number;
  importedAt: number;
  lastOpenedAt: number;
  moments: LibraryMoment[];
}

export interface LibraryIndex {
  v: number;
  owner: string;
  entries: LibraryEntry[];
}

export function emptyIndex(owner: string): LibraryIndex {
  return { v: INDEX_VERSION, owner, entries: [] };
}

// ---- Comptes ----

/** Le nom du dossier d'un compte : son identifiant, seulement s'il ne peut
 * désigner aucun autre chemin (lettres, chiffres, tirets). Sinon : rien n'est gardé. */
export function ownerFolder(userId: string | null | undefined): string | null {
  return typeof userId === "string" && /^[A-Za-z0-9-]{1,64}$/.test(userId) ? userId : null;
}

/** Les dossiers de `mes-videos/` qui ne sont pas ceux du compte connecté (tous, si personne). */
export function strangerFolders(folderNames: readonly string[], owner: string | null): string[] {
  return folderNames.filter((name) => name !== owner);
}

// ---- Le lien ----

/** La clé et l'adresse publique d'un lien, ou null (lien court TikTok pas encore résolu, adresse inconnue). */
export function libraryKey(url: string): { key: string; url: string; platform: VideoPlatform; creatorHandle: string | null } | null {
  const link = normalizeVideoLink(url);
  return link ? { key: `${link.platform}:${link.videoKey}`, url: link.canonicalUrl, platform: link.platform, creatorHandle: link.creatorHandle } : null;
}

// ---- Lire l'index ----

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isName = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(value) && value !== "." && value !== "..";
const isDimension = (value: unknown): value is number | null => value === null || isCount(value);

function readFile(raw: unknown): LibraryFile | null {
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (!isName(file.name) || (file.kind !== "photo" && file.kind !== "video") || !isCount(file.bytes) || file.bytes === 0) return null;
  if (!isDimension(file.width) || !isDimension(file.height) || !isDimension(file.durationSeconds)) return null;
  return { name: file.name, kind: file.kind, bytes: file.bytes, width: file.width, height: file.height, durationSeconds: file.durationSeconds };
}

function readMoment(raw: unknown): LibraryMoment | null {
  if (typeof raw !== "object" || raw === null) return null;
  const moment = raw as Record<string, unknown>;
  if (typeof moment.searchId !== "string" || moment.searchId.length === 0 || moment.searchId.length > 64) return null;
  if (!isCount(moment.itemIndex) || !Number.isInteger(moment.itemIndex) || !isDimension(moment.seconds) || !isCount(moment.searchedAt)) return null;
  return { searchId: moment.searchId, itemIndex: moment.itemIndex, seconds: moment.seconds, searchedAt: moment.searchedAt };
}

function readEntry(raw: unknown): LibraryEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  if (!isName(entry.id) || !entry.id.startsWith(ENTRY_PREFIX) || typeof entry.url !== "string") return null;
  // La clé est recalculée depuis l'adresse publique : un index modifié à la main ne peut rien y glisser d'autre.
  const link = libraryKey(entry.url);
  if (!link || link.key !== entry.key || link.platform !== entry.platform || link.url !== entry.url) return null;
  if (entry.creatorHandle !== null && (typeof entry.creatorHandle !== "string" || !/^[A-Za-z0-9._]{1,40}$/.test(entry.creatorHandle))) return null;
  if (!Array.isArray(entry.files) || entry.files.length === 0 || entry.files.length > MEDIA_MAX_ITEMS) return null;
  const files = entry.files.map(readFile);
  if (files.some((file) => file === null)) return null;
  const poster = entry.poster as Record<string, unknown> | null;
  if (typeof poster !== "object" || poster === null || poster.name !== POSTER_FILE || !isCount(poster.bytes) || poster.bytes === 0) return null;
  if (!isCount(entry.bytes) || !isCount(entry.importedAt) || !isCount(entry.lastOpenedAt) || !Array.isArray(entry.moments)) return null;
  const names = new Set((files as LibraryFile[]).map((file) => file.name));
  if (names.size !== files.length || names.has(POSTER_FILE)) return null;
  return {
    id: entry.id,
    key: link.key,
    url: link.url,
    platform: link.platform,
    creatorHandle: entry.creatorHandle as string | null,
    files: files as LibraryFile[],
    poster: { name: POSTER_FILE, bytes: poster.bytes },
    bytes: entry.bytes,
    importedAt: entry.importedAt,
    lastOpenedAt: entry.lastOpenedAt,
    moments: entry.moments.map(readMoment).filter((moment): moment is LibraryMoment => moment !== null),
  };
}

/** L'index lu sur le disque. null : illisible, d'une autre version, ou d'un
 * autre compte que son dossier — on repart alors de rien ET on efface les
 * sous-dossiers (aucun fichier sans entrée ne reste). Une entrée mal formée
 * est simplement oubliée (son dossier part au ménage). */
export function parseIndex(raw: string | null, owner: string): LibraryIndex | null {
  if (raw === null) return emptyIndex(owner);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const index = data as Record<string, unknown>;
  if (index.v !== INDEX_VERSION || index.owner !== owner || !Array.isArray(index.entries)) return null;
  const entries: LibraryEntry[] = [];
  const keys = new Set<string>();
  const ids = new Set<string>();
  for (const raw of index.entries) {
    const entry = readEntry(raw);
    if (!entry || keys.has(entry.key) || ids.has(entry.id)) continue;
    keys.add(entry.key);
    ids.add(entry.id);
    entries.push(entry);
  }
  return { v: INDEX_VERSION, owner, entries };
}

export function serializeIndex(index: LibraryIndex): string {
  return JSON.stringify(index);
}

// ---- Les 30 jours ----

export function expiresAt(entry: Pick<LibraryEntry, "importedAt">): number {
  return entry.importedAt + LIBRARY_TTL_MS;
}

export function isExpired(entry: Pick<LibraryEntry, "importedAt">, now: number): boolean {
  return now >= expiresAt(entry);
}

/** Ce que montre « Mes vidéos » : jamais une publication expirée (même avant le
 * ménage), la plus récemment ouverte d'abord. */
export function visibleEntries(entries: readonly LibraryEntry[], now: number): LibraryEntry[] {
  return entries.filter((entry) => !isExpired(entry, now)).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

/** Les fichiers d'une entrée sont-ils tous là, à la taille notée ? `sizeOf` : la taille sur le disque, ou null (absent). */
export function entryIntact(entry: LibraryEntry, sizeOf: (name: string) => number | null): boolean {
  return [...entry.files, entry.poster].every((file) => sizeOf(file.name) === file.bytes);
}

// ---- Garder une nouvelle publication ----

export type NotKeptReason = "too_big" | "low_space" | "no_key";

/** Garder la publication qu'on vient de télécharger (`candidateBytes`, déjà
 * sur le disque : `freeBytes` en tient compte) ? `evict` : les entrées à
 * retirer d'abord (expirées, puis les ouvertes il y a le plus longtemps, pour
 * tenir dans 400 Mo, 40 entrées et 2 Go libres) ; jamais une entrée de
 * `protectedIds` (celle qui est à l'écran). Si cela ne suffit pas, rien
 * n'est gardé, et seules les expirées partent. */
export function planKeep(input: {
  entries: readonly LibraryEntry[];
  candidateBytes: number;
  freeBytes: number | null;
  now: number;
  protectedIds?: readonly string[];
}): { keep: true; evict: string[] } | { keep: false; evict: string[]; reason: NotKeptReason } {
  const { entries, candidateBytes, now } = input;
  const expired = entries.filter((entry) => isExpired(entry, now)).map((entry) => entry.id);
  if (!(candidateBytes > 0) || candidateBytes > ENTRY_MAX_BYTES) return { keep: false, evict: expired, reason: "too_big" };
  // Place libre inconnue ou illisible : le plus prudent, ne rien garder.
  if (typeof input.freeBytes !== "number" || !Number.isFinite(input.freeBytes) || input.freeBytes <= 0) return { keep: false, evict: expired, reason: "low_space" };
  const protectedIds = new Set(input.protectedIds ?? []);
  const evict = [...expired];
  let kept = entries.filter((entry) => !isExpired(entry, now));
  let freed = entries.filter((entry) => isExpired(entry, now)).reduce((sum, entry) => sum + entry.bytes, 0);
  const total = () => kept.reduce((sum, entry) => sum + entry.bytes, 0);
  const fits = () => kept.length + 1 <= LIBRARY_MAX_ENTRIES && total() + candidateBytes <= LIBRARY_MAX_BYTES && input.freeBytes! + freed >= MIN_FREE_BYTES;
  const oldestFirst = [...kept].filter((entry) => !protectedIds.has(entry.id)).sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
  for (const entry of oldestFirst) {
    if (fits()) break;
    evict.push(entry.id);
    kept = kept.filter((other) => other.id !== entry.id);
    freed += entry.bytes;
  }
  if (fits()) return { keep: true, evict };
  return { keep: false, evict: expired, reason: input.freeBytes + freed < MIN_FREE_BYTES ? "low_space" : "too_big" };
}

// ---- Les moments ----

/** Note un moment cherché (la même recherche notée deux fois : la dernière gagne). */
export function addMoment(entry: LibraryEntry, moment: LibraryMoment): LibraryEntry {
  const moments = [...entry.moments.filter((other) => other.searchId !== moment.searchId), moment].slice(-ENTRY_MAX_MOMENTS);
  return { ...entry, moments };
}

/** Le moment à rouvrir pour une recherche : l'élément existe toujours ; une seconde bornée à la vidéo. */
export function momentFor(entry: LibraryEntry, searchId: string): LibraryMoment | null {
  const moment = entry.moments.find((other) => other.searchId === searchId);
  if (!moment || moment.itemIndex >= entry.files.length) return null;
  return moment;
}

/** Une recherche effacée : son moment part ; la publication aussi si elle n'en a plus aucun autre. */
export function forgetSearchPlan(index: LibraryIndex, searchId: string): { index: LibraryIndex; removedEntryIds: string[]; changed: boolean } {
  const removedEntryIds: string[] = [];
  let changed = false;
  const entries: LibraryEntry[] = [];
  for (const entry of index.entries) {
    if (!entry.moments.some((moment) => moment.searchId === searchId)) {
      entries.push(entry);
      continue;
    }
    changed = true;
    const moments = entry.moments.filter((moment) => moment.searchId !== searchId);
    if (moments.length === 0) removedEntryIds.push(entry.id);
    else entries.push({ ...entry, moments });
  }
  return { index: { ...index, entries }, removedEntryIds, changed };
}

// ---- Le ménage ----

/** Ce que le ménage retire : les entrées expirées ou abîmées (fichier
 * manquant, taille différente), celles au-delà des plafonds (les ouvertes il
 * y a le plus longtemps), et tout sous-dossier sans entrée — téléchargement
 * interrompu (`partiel-`), publication de la séance précédente (`seance-`),
 * reste d'une entrée oubliée — sauf ceux qu'un téléchargement ou une séance
 * en cours utilise (`liveFolders`). */
export function planSweep(input: {
  entries: readonly LibraryEntry[];
  now: number;
  intact: (entry: LibraryEntry) => boolean;
  folders: readonly string[];
  liveFolders?: ReadonlySet<string>;
}): { entries: LibraryEntry[]; removedEntryIds: string[]; removedFolders: string[]; reasons: { expired: number; space: number } } {
  const removedEntryIds: string[] = [];
  let expired = 0;
  let space = 0;
  let entries = input.entries.filter((entry) => {
    if (isExpired(entry, input.now)) {
      expired += 1;
      removedEntryIds.push(entry.id);
      return false;
    }
    if (!input.intact(entry)) {
      removedEntryIds.push(entry.id);
      return false;
    }
    return true;
  });
  // Plafonds (un réglage abaissé, ou un index ancien) : les ouvertes il y a le plus longtemps partent.
  const byOldest = [...entries].sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
  let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  for (const entry of byOldest) {
    if (entries.length <= LIBRARY_MAX_ENTRIES && total <= LIBRARY_MAX_BYTES) break;
    entries = entries.filter((other) => other.id !== entry.id);
    total -= entry.bytes;
    space += 1;
    removedEntryIds.push(entry.id);
  }
  const keptIds = new Set(entries.map((entry) => entry.id));
  const live = input.liveFolders ?? new Set<string>();
  const removedFolders = input.folders.filter((name) => name !== INDEX_FILE && name !== INDEX_TEMP_FILE && !keptIds.has(name) && !live.has(name));
  return { entries, removedEntryIds, removedFolders, reasons: { expired, space } };
}

// ---- Le téléchargement ----

/** Ce qu'une obtention a rendu peut-il être téléchargé ? Rien (no_media),
 * trop d'éléments (too_large), une adresse qui n'est pas une adresse web
 * (no_media) : le lecteur officiel prend alors le relais. Une adresse lue par
 * le téléphone doit être en https ; celle de notre serveur suit l'adresse du
 * serveur (http seulement en développement). */
export function checkRemote(remote: RemoteMedia): MediaFailure | null {
  if (!remote || !Array.isArray(remote.items) || remote.items.length === 0) return "no_media";
  if (remote.items.length > MEDIA_MAX_ITEMS) return "too_large";
  for (const item of remote.items) {
    if (item.kind !== "photo" && item.kind !== "video") return "no_media";
    let protocol: string;
    try {
      protocol = new URL(item.url).protocol;
    } catch {
      return "no_media";
    }
    if (protocol !== "https:" && !(protocol === "http:" && remote.origin === "server")) return "no_media";
  }
  return null;
}

/** La sorte de fichier reconnue à ses premiers octets (jamais à l'adresse ni
 * à l'en-tête annoncé) : vidéo MP4/MOV, ou image JPEG, PNG, WebP, HEIC/AVIF. */
export type SniffedType = "mp4" | "jpeg" | "png" | "webp" | "heic";

export function sniffType(head: Uint8Array): SniffedType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "png";
  const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to));
  if (head.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (head.length >= 12 && ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    return ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1", "avif"].includes(brand) ? "heic" : "mp4";
  }
  return null;
}

/** Le fichier a-t-il la sorte attendue pour son élément ? */
export function typeMatches(kind: "photo" | "video", sniffed: SniffedType | null): boolean {
  if (sniffed === null) return false;
  return kind === "video" ? sniffed === "mp4" : sniffed !== "mp4";
}

/** Le nom définitif d'un élément (dans l'ordre de la publication). */
export function itemFileName(index: number, kind: "photo" | "video", sniffed: SniffedType): string {
  const extension = kind === "video" ? "mp4" : sniffed === "jpeg" ? "jpg" : sniffed;
  return `${kind === "video" ? "video" : "photo"}-${index + 1}.${extension}`;
}

/** Une taille annoncée (ou constatée) au-delà de la borne d'un élément. */
export function itemTooLarge(bytes: number | null | undefined): boolean {
  return typeof bytes === "number" && bytes > MEDIA_ITEM_MAX_BYTES;
}

/** L'avancement d'un téléchargement : chaque élément compte pour sa part ; un élément pas encore commencé (rien
 * d'écrit, taille inconnue : 4 à la fois au plus) compte pour 0. null tant que rien n'est connu (aucun élément fini,
 * aucune taille), ou qu'un élément en cours écrit sans taille connue. */
export function overallProgress(items: readonly { done: boolean; written: number; total: number | null }[]): number | null {
  if (items.length === 0) return null;
  let sum = 0;
  let known = false;
  for (const item of items) {
    if (item.done) {
      sum += 1;
      known = true;
    } else if (item.total !== null && item.total > 0) {
      sum += Math.min(1, Math.max(0, item.written / item.total));
      known = true;
    } else if (item.written > 0) return null;
  }
  return known ? Math.min(1, sum / items.length) : null;
}

// ---- Les mots ----

/** Vidéo seule, une photo, ou plusieurs éléments (un carrousel, même mêlé d'une vidéo). */
export function libraryKind(files: readonly Pick<LibraryFile, "kind">[]): LibraryKind {
  if (files.length === 1) return files[0]!.kind === "video" ? "video" : "photo";
  return "photos";
}

/** Combien de pièces différentes y ont été cherchées (une recherche = une pièce). */
export function piecesCount(entry: Pick<LibraryEntry, "moments">): number {
  return entry.moments.length;
}

/** Le jour local d'une date, au format « AAAA-MM-JJ » (pour formatDayMonth). */
export function localDay(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** La place prise, arrondie au mégaoctet (« 140 Mo »), au moins 1. */
export function megabytes(bytes: number): number {
  return Math.max(1, Math.round(bytes / MB));
}

// ---- Ce que la bibliothèque offre aux écrans (media-library.ts et .web.ts) ----

/** Une publication gardée, telle que la montrent « Mes vidéos », la feuille et Réglages. */
export interface KeptMedia {
  id: string;
  /** L'adresse publique : un toucher rouvre la publication par le même chemin qu'un lien partagé. */
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
  kind: LibraryKind;
  pieces: number;
  posterUri: string;
  expiresAt: number;
  bytes: number;
}

/** Le moment d'une recherche faite sur une publication gardée. `photoIndex` :
 * le numéro de la photo (0, 1, …) ; `itemIndex` en est le nom général (un
 * carrousel peut mêler une vidéo). `seconds` : pour une vidéo. */
export interface MomentInput {
  searchId: string;
  seconds?: number | null;
  photoIndex?: number;
  itemIndex?: number;
}

/** Ce que rend importMedia (contrat commun du build 7, § 2). */
export type ImportMediaResult = { ok: true; media: LocalMedia } | { ok: false; reason: MediaFailure };

export interface ImportMediaOptions {
  signal?: AbortSignal;
  /** 0 à 1 sur l'ensemble des éléments quand les tailles sont connues, sinon null. */
  onProgress?: (fraction: number | null) => void;
}

/** Le moment normalisé : un élément qui existe, une seconde positive ou rien. */
export function normalizeMoment(input: MomentInput, filesCount: number, now: number): LibraryMoment | null {
  if (typeof input.searchId !== "string" || input.searchId.length === 0 || input.searchId.length > 64) return null;
  const rawIndex = input.itemIndex ?? input.photoIndex ?? 0;
  const itemIndex = Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < filesCount ? rawIndex : null;
  if (itemIndex === null) return null;
  const seconds = typeof input.seconds === "number" && Number.isFinite(input.seconds) && input.seconds >= 0 ? input.seconds : null;
  return { searchId: input.searchId, itemIndex, seconds, searchedAt: now };
}

/** La vue d'une entrée pour les écrans. */
export function keptView(entry: LibraryEntry, posterUri: string): KeptMedia {
  return {
    id: entry.id,
    url: entry.url,
    platform: entry.platform,
    creatorHandle: entry.creatorHandle,
    kind: libraryKind(entry.files),
    pieces: piecesCount(entry),
    posterUri,
    expiresAt: expiresAt(entry),
    bytes: entry.bytes,
  };
}
