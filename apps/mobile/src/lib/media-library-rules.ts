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
  /** L'affiche sur le téléphone (builds 7-8 : tirée du premier élément ; build 9 : la copie du moment spotté), ou null. */
  posterUri: string | null;
  expiresAt: number;
  bytes: number;
  /** Build 9 (traces), sans copie du moment : la photo de boutique de la pièce trouvée (jamais une image de la plateforme). */
  pieceImage?: TracePieceImage | null;
  /** Build 9 (traces) : la dernière recherche faite sur cette publication — le toucher la rouvre à son moment. */
  lastSearchId?: string | null;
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

// ==== Build 9 (lot « traces ») : « Mes vidéos » et « Une autre pièce » sans aucun fichier de la plateforme ====
//
// Plan du build 9, partie 4, corrigée par la partie 9.1 point 7 (décisions du fondateur du 8 décembre 2026) : plus
// aucun média de TikTok ou d'Instagram n'est téléchargé ni gardé (règle Apple 5.2.3). Par recherche faite dans un
// lecteur, le téléphone garde une TRACE : le lien public (sans paramètre de suivi), la plateforme, le @compte s'il
// est connu, l'instant au dixième de seconde, le numéro de l'élément (carrousel, diaporama), l'identifiant de la
// recherche et sa date ; l'adresse de la photo de boutique de la première pièce trouvée (une image de boutique, jamais
// de la plateforme) ; et la COPIE DU MOMENT SPOTTÉ : l'image sur laquelle la personne a entouré, prise sur le
// téléphone (jamais téléchargée). Sur ce téléphone seulement, dans le cache de l'app (hors sauvegarde iCloud), 30
// jours au plus après la recherche ; « Effacer l'historique », effacer la recherche et la déconnexion la retirent.
// Jamais : la vidéo, les photos de la publication, une adresse de média, la pièce, la boutique ni le prix.
// Allumé par MOMENT_TRACES (lib/player-flags.ts), éteint jusqu'au lot « branchement ».

/** Le dossier des traces, dans le cache de l'app (un sous-dossier par compte, comme « mes-videos »). */
export const TRACE_FOLDER = "mes-videos-traces";
export const TRACE_INDEX_VERSION = 1;
/** 30 jours à partir de la recherche (rouvrir ne prolonge pas). */
export const TRACE_TTL_MS = 30 * DAY_MS;
/** Publications retenues au plus (les ouvertes il y a le plus longtemps partent d'abord). */
export const TRACE_MAX_ENTRIES = 40;
/** Moments retenus par publication (les plus récents). */
export const TRACE_MAX_MOMENTS = 50;
/** Une copie du moment plus lourde n'est pas gardée (la trace l'est, sans image). */
export const MOMENT_IMAGE_MAX_BYTES = 20 * MB;
/** Au-delà, les images des moments les plus anciens partent d'abord (leurs traces restent). */
export const MOMENT_IMAGES_MAX_BYTES = 200 * MB;
/** Aucune copie du moment (2 à 4 Mo) si le téléphone garderait moins de place libre que ceci. Propre aux copies :
 * MIN_FREE_BYTES (2 Go) était fait pour garder des vidéos de plusieurs dizaines de Mo, et la place libre lue sur iOS
 * (Paths.availableDiskSpace) ne compte pas l'espace qu'iOS peut libérer lui-même : souvent sous 2 Go sur un iPhone
 * bien rempli, alors que Réglages affiche bien plus. */
export const MOMENT_MIN_FREE_BYTES = 200 * MB;
/** Le nom de fichier d'une copie du moment. */
export const MOMENT_IMAGE_PREFIX = "moment-";
/** Les sources d'une recherche lancée depuis un lecteur (les seules qui laissent une trace). */
export const PLAYER_SPOT_SOURCES: readonly string[] = ["tiktok_player", "instagram_player"];
/** La route du lecteur, dans la pile de l'app (app/(app)/_layout.tsx). */
export const PLAYER_ROUTE = "spot/lecteur";

export interface TraceImage {
  name: string;
  bytes: number;
  width: number | null;
  height: number | null;
}

/** La photo de boutique de la pièce trouvée (adresses https de la boutique, comme dans l'historique). */
export interface TracePieceImage {
  url: string;
  hdUrl: string | null;
}

/** Une recherche faite dans un lecteur : l'élément (0 pour une vidéo seule), l'instant au dixième (vidéo). */
export interface TraceMoment {
  searchId: string;
  itemIndex: number;
  seconds: number | null;
  searchedAt: number;
  image: TraceImage | null;
  pieceImage: TracePieceImage | null;
}

export interface TraceEntry {
  /** « plateforme:clé » (normalizeVideoLink) : le même lien n'a qu'une entrée. */
  key: string;
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
  kind: LibraryKind;
  addedAt: number;
  lastOpenedAt: number;
  moments: TraceMoment[];
}

export interface TraceIndex {
  v: number;
  owner: string;
  entries: TraceEntry[];
}

export function emptyTraceIndex(owner: string): TraceIndex {
  return { v: TRACE_INDEX_VERSION, owner, entries: [] };
}

/** L'instant arrondi au dixième de seconde (0 à 24 h), ou null. */
export function traceSeconds(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 86_400) return null;
  return Math.round(value * 10) / 10;
}

/** Une adresse de boutique gardée seulement si elle est en https (jamais un fichier, jamais autre chose). */
export function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/** L'extension de la copie du moment, d'après le nom de l'image prise (jpg par défaut). */
export function momentExtension(name: string): string {
  const match = /\.([A-Za-z0-9]{1,5})$/.exec(name);
  const extension = match ? match[1]!.toLowerCase() : "";
  if (extension === "jpeg" || extension === "jpg") return "jpg";
  return ["png", "heic", "webp"].includes(extension) ? extension : "jpg";
}

/** La sorte de publication d'une trace : celle donnée par le lecteur ; sinon un élément au-delà du premier, une
 * publication de photos TikTok (`/photo/`) ou une publication Instagram (`/p/`) disent « ces photos » ; sinon vidéo. */
export function traceKind(url: string, itemIndex: number, given?: LibraryKind | null): LibraryKind {
  if (given === "video" || given === "photo" || given === "photos") return given;
  if (itemIndex > 0) return "photos";
  return /\/photo\/|instagram\.com\/p\//i.test(url) ? "photos" : "video";
}

// ---- Lire l'index des traces ----

const isSearchId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 64;

function readTraceImage(raw: unknown): TraceImage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const image = raw as Record<string, unknown>;
  if (!isName(image.name) || !image.name.startsWith(MOMENT_IMAGE_PREFIX) || !isCount(image.bytes) || image.bytes === 0 || image.bytes > MOMENT_IMAGE_MAX_BYTES) return null;
  if (!isDimension(image.width) || !isDimension(image.height)) return null;
  return { name: image.name, bytes: image.bytes, width: image.width, height: image.height };
}

function readPieceImage(raw: unknown): TracePieceImage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const piece = raw as Record<string, unknown>;
  const url = httpsUrl(piece.url);
  if (!url) return null;
  return { url, hdUrl: httpsUrl(piece.hdUrl) };
}

function readTraceMoment(raw: unknown): TraceMoment | null {
  if (typeof raw !== "object" || raw === null) return null;
  const moment = raw as Record<string, unknown>;
  if (!isSearchId(moment.searchId) || !isCount(moment.itemIndex) || !Number.isInteger(moment.itemIndex) || !isCount(moment.searchedAt)) return null;
  if (moment.seconds !== null && traceSeconds(moment.seconds) === null) return null;
  return {
    searchId: moment.searchId,
    itemIndex: moment.itemIndex,
    seconds: traceSeconds(moment.seconds),
    searchedAt: moment.searchedAt,
    image: moment.image === null ? null : readTraceImage(moment.image),
    pieceImage: moment.pieceImage === null ? null : readPieceImage(moment.pieceImage),
  };
}

function readTraceEntry(raw: unknown): TraceEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.url !== "string") return null;
  // La clé est recalculée depuis l'adresse publique : un index modifié à la main ne peut rien y glisser d'autre.
  const link = libraryKey(entry.url);
  if (!link || link.key !== entry.key || link.platform !== entry.platform || link.url !== entry.url) return null;
  if (entry.creatorHandle !== null && (typeof entry.creatorHandle !== "string" || !/^[A-Za-z0-9._]{1,40}$/.test(entry.creatorHandle))) return null;
  if (entry.kind !== "video" && entry.kind !== "photo" && entry.kind !== "photos") return null;
  if (!isCount(entry.addedAt) || !isCount(entry.lastOpenedAt) || !Array.isArray(entry.moments)) return null;
  const moments: TraceMoment[] = [];
  for (const raw of entry.moments) {
    const moment = readTraceMoment(raw);
    if (moment && !moments.some((other) => other.searchId === moment.searchId)) moments.push(moment);
  }
  return {
    key: link.key,
    url: link.url,
    platform: link.platform,
    creatorHandle: entry.creatorHandle as string | null,
    kind: entry.kind,
    addedAt: entry.addedAt,
    lastOpenedAt: entry.lastOpenedAt,
    moments: moments.slice(-TRACE_MAX_MOMENTS),
  };
}

/** L'index des traces lu sur le disque. null : illisible, d'une autre version ou d'un autre compte (on repart de
 * rien, et le dossier est vidé). Une entrée ou un moment mal formé est oublié ; une image nommée deux fois n'est
 * gardée qu'au premier moment (jamais deux traces pour un seul fichier). */
export function parseTraceIndex(raw: string | null, owner: string): TraceIndex | null {
  if (raw === null) return emptyTraceIndex(owner);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const index = data as Record<string, unknown>;
  if (index.v !== TRACE_INDEX_VERSION || index.owner !== owner || !Array.isArray(index.entries)) return null;
  const entries: TraceEntry[] = [];
  const keys = new Set<string>();
  const images = new Set<string>();
  for (const raw of index.entries) {
    const entry = readTraceEntry(raw);
    if (!entry || keys.has(entry.key)) continue;
    keys.add(entry.key);
    entries.push({
      ...entry,
      moments: entry.moments.map((moment) => {
        if (!moment.image) return moment;
        if (images.has(moment.image.name)) return { ...moment, image: null };
        images.add(moment.image.name);
        return moment;
      }),
    });
  }
  return { v: TRACE_INDEX_VERSION, owner, entries: entries.slice(-TRACE_MAX_ENTRIES) };
}

export function serializeTraceIndex(index: TraceIndex): string {
  return JSON.stringify(index);
}

// ---- Les 30 jours ----

export function traceMomentExpired(moment: Pick<TraceMoment, "searchedAt">, now: number): boolean {
  return now >= moment.searchedAt + TRACE_TTL_MS;
}

/** Jusqu'à quand la publication reste dans « Mes vidéos » : 30 jours après sa dernière recherche (ou après son
 * arrivée, pour une entrée des builds 7-8 sans recherche). */
export function traceExpiresAt(entry: Pick<TraceEntry, "addedAt" | "moments">): number {
  return Math.max(entry.addedAt, ...entry.moments.map((moment) => moment.searchedAt)) + TRACE_TTL_MS;
}

/** L'entrée telle qu'elle vit encore : ses moments de moins de 30 jours ; null si plus rien ne la garde. */
export function liveTraceEntry(entry: TraceEntry, now: number): TraceEntry | null {
  const moments = entry.moments.filter((moment) => !traceMomentExpired(moment, now));
  if (moments.length === 0 && now >= entry.addedAt + TRACE_TTL_MS) return null;
  return moments.length === entry.moments.length ? entry : { ...entry, moments };
}

/** Ce que montre « Mes vidéos » : jamais une trace expirée (même avant le ménage), la plus récemment ouverte d'abord. */
export function visibleTraceEntries(entries: readonly TraceEntry[], now: number): TraceEntry[] {
  return entries
    .map((entry) => liveTraceEntry(entry, now))
    .filter((entry): entry is TraceEntry => entry !== null)
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

const imagesOf = (moments: readonly TraceMoment[]): string[] => moments.flatMap((moment) => (moment.image ? [moment.image.name] : []));

/** Le ménage des traces (à l'ajout et une fois par visite) : moments et entrées expirés ; au-delà de 40 publications,
 * les ouvertes il y a le plus longtemps ; au-delà de 50 moments, les plus anciens ; au-delà de 200 Mo d'images, les
 * images des moments les plus anciens (la trace reste, sans image). `protectSearchId` : le moment qu'on vient
 * d'ajouter, et son entrée, ne partent jamais. Rend les images à effacer. */
export function pruneTraces(index: TraceIndex, now: number, protectSearchId: string | null = null): { index: TraceIndex; dropped: string[]; changed: boolean } {
  const dropped: string[] = [];
  let changed = false;
  let entries: TraceEntry[] = [];
  for (const entry of index.entries) {
    const live = liveTraceEntry(entry, now);
    if (live !== entry) {
      changed = true;
      const kept = new Set(live ? live.moments.map((moment) => moment.searchId) : []);
      dropped.push(...imagesOf(entry.moments.filter((moment) => !kept.has(moment.searchId))));
    }
    if (!live) continue;
    if (live.moments.length > TRACE_MAX_MOMENTS) {
      const sorted = [...live.moments].sort((a, b) => a.searchedAt - b.searchedAt);
      const excess = sorted.filter((moment) => moment.searchId !== protectSearchId).slice(0, live.moments.length - TRACE_MAX_MOMENTS);
      const gone = new Set(excess.map((moment) => moment.searchId));
      dropped.push(...imagesOf(excess));
      entries.push({ ...live, moments: live.moments.filter((moment) => !gone.has(moment.searchId)) });
      changed = true;
    } else entries.push(live);
  }
  const isProtected = (entry: TraceEntry) => protectSearchId !== null && entry.moments.some((moment) => moment.searchId === protectSearchId);
  if (entries.length > TRACE_MAX_ENTRIES) {
    const oldestFirst = entries.filter((entry) => !isProtected(entry)).sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
    const gone = new Set(oldestFirst.slice(0, entries.length - TRACE_MAX_ENTRIES).map((entry) => entry.key));
    for (const entry of entries) if (gone.has(entry.key)) dropped.push(...imagesOf(entry.moments));
    entries = entries.filter((entry) => !gone.has(entry.key));
    changed = true;
  }
  let total = entries.reduce((sum, entry) => sum + entry.moments.reduce((inner, moment) => inner + (moment.image?.bytes ?? 0), 0), 0);
  if (total > MOMENT_IMAGES_MAX_BYTES) {
    const withImage = entries
      .flatMap((entry) => entry.moments.filter((moment) => moment.image && moment.searchId !== protectSearchId).map((moment) => ({ key: entry.key, moment })))
      .sort((a, b) => a.moment.searchedAt - b.moment.searchedAt);
    const stripped = new Set<string>();
    for (const { key, moment } of withImage) {
      if (total <= MOMENT_IMAGES_MAX_BYTES) break;
      total -= moment.image!.bytes;
      dropped.push(moment.image!.name);
      stripped.add(`${key}|${moment.searchId}`);
    }
    entries = entries.map((entry) => ({ ...entry, moments: entry.moments.map((moment) => (stripped.has(`${entry.key}|${moment.searchId}`) ? { ...moment, image: null } : moment)) }));
    changed = true;
  }
  return { index: { ...index, entries }, dropped, changed };
}

// ---- Noter une trace ----

/** Une recherche faite dans un lecteur devient le moment de sa publication (la même recherche notée deux fois : la
 * dernière gagne, son ancienne image part). La publication est la plus récemment ouverte. */
export function addTraceMoment(
  index: TraceIndex,
  input: { link: { key: string; url: string; platform: VideoPlatform; creatorHandle: string | null }; kind: LibraryKind; creatorHandle: string | null; moment: TraceMoment },
  now: number
): { index: TraceIndex; dropped: string[] } {
  const { link, moment } = input;
  const dropped: string[] = [];
  const existing = index.entries.find((entry) => entry.key === link.key);
  let entries: TraceEntry[];
  if (existing) {
    const replaced = existing.moments.filter((other) => other.searchId === moment.searchId);
    dropped.push(...imagesOf(replaced));
    const updated: TraceEntry = {
      ...existing,
      creatorHandle: input.creatorHandle ?? existing.creatorHandle,
      // Un élément au-delà du premier dit « ces photos », même si la première trace a été prise sur une photo.
      kind: moment.itemIndex > 0 ? "photos" : existing.kind,
      lastOpenedAt: now,
      moments: [...existing.moments.filter((other) => other.searchId !== moment.searchId), moment],
    };
    entries = index.entries.map((entry) => (entry.key === link.key ? updated : entry));
  } else {
    entries = [
      ...index.entries,
      { key: link.key, url: link.url, platform: link.platform, creatorHandle: input.creatorHandle ?? link.creatorHandle, kind: input.kind, addedAt: now, lastOpenedAt: now, moments: [moment] },
    ];
  }
  const pruned = pruneTraces({ ...index, entries }, now, moment.searchId);
  return { index: pruned.index, dropped: [...dropped, ...pruned.dropped] };
}

/** La trace d'une recherche (moins de 30 jours), ou null. */
export function findTrace(index: TraceIndex, searchId: string, now: number): { entry: TraceEntry; moment: TraceMoment } | null {
  for (const entry of index.entries) {
    const moment = entry.moments.find((other) => other.searchId === searchId);
    if (moment) return traceMomentExpired(moment, now) ? null : { entry, moment };
  }
  return null;
}

/** La publication vient d'être rouverte : la plus récemment ouverte de « Mes vidéos ». */
export function touchTrace(index: TraceIndex, key: string, now: number): TraceIndex {
  return { ...index, entries: index.entries.map((entry) => (entry.key === key ? { ...entry, lastOpenedAt: now } : entry)) };
}

/** Une recherche effacée : son moment part (et son image) ; la publication aussi si elle n'en a plus aucun autre. */
export function forgetTraceSearch(index: TraceIndex, searchId: string): { index: TraceIndex; dropped: string[]; changed: boolean } {
  const dropped: string[] = [];
  let changed = false;
  const entries: TraceEntry[] = [];
  for (const entry of index.entries) {
    const gone = entry.moments.filter((moment) => moment.searchId === searchId);
    if (gone.length === 0) {
      entries.push(entry);
      continue;
    }
    changed = true;
    dropped.push(...imagesOf(gone));
    const moments = entry.moments.filter((moment) => moment.searchId !== searchId);
    if (moments.length > 0) entries.push({ ...entry, moments });
  }
  return { index: { ...index, entries }, dropped, changed };
}

/** « Retirer de Mes vidéos » : la publication part, avec ses images ; l'historique reste. */
export function removeTraceEntry(index: TraceIndex, key: string): { index: TraceIndex; dropped: string[]; changed: boolean } {
  const entry = index.entries.find((other) => other.key === key);
  if (!entry) return { index, dropped: [], changed: false };
  return { index: { ...index, entries: index.entries.filter((other) => other.key !== key) }, dropped: imagesOf(entry.moments), changed: true };
}

/** Le ménage d'une visite : celui de pruneTraces ; une image absente ou abîmée (taille différente) quitte sa trace
 * (la trace reste) ; tout fichier du dossier qui n'est ni l'index ni une image d'une trace part (copie restée d'une
 * app arrêtée, image d'une trace oubliée). `sizeOf` : la taille sur le disque, ou null (absent). */
export function planTraceSweep(input: { index: TraceIndex; now: number; files: readonly string[]; sizeOf: (name: string) => number | null }): { index: TraceIndex; removeFiles: string[]; changed: boolean } {
  const pruned = pruneTraces(input.index, input.now);
  let changed = pruned.changed;
  const broken: string[] = [];
  const entries = pruned.index.entries.map((entry) => ({
    ...entry,
    moments: entry.moments.map((moment) => {
      if (!moment.image || input.sizeOf(moment.image.name) === moment.image.bytes) return moment;
      changed = true;
      broken.push(moment.image.name);
      return { ...moment, image: null };
    }),
  }));
  const index = { ...pruned.index, entries };
  const referenced = new Set(entries.flatMap((entry) => imagesOf(entry.moments)));
  const removeFiles = [...new Set([...pruned.dropped, ...broken, ...input.files.filter((name) => name !== INDEX_FILE && name !== INDEX_TEMP_FILE && !referenced.has(name))])].filter(
    (name) => !referenced.has(name) && input.files.includes(name)
  );
  return { index, removeFiles, changed };
}

// ---- Les builds 7-8 ----

/** Au premier passage du build 9 : chaque publication gardée par les builds 7-8 (encore dans ses 30 jours) devient
 * une trace — son lien, son @compte, sa sorte, ses moments (instant au dixième, élément) — sans aucun fichier ni
 * affiche ; ses fichiers sont ensuite effacés (media-library.ts). */
export function tracesFromLegacy(legacy: LibraryIndex, now: number): TraceEntry[] {
  return legacy.entries
    .filter((entry) => !isExpired(entry, now))
    .map((entry) => ({
      key: entry.key,
      url: entry.url,
      platform: entry.platform,
      creatorHandle: entry.creatorHandle,
      kind: libraryKind(entry.files),
      addedAt: entry.importedAt,
      lastOpenedAt: entry.lastOpenedAt,
      moments: entry.moments
        .map((moment) => ({ searchId: moment.searchId, itemIndex: moment.itemIndex, seconds: traceSeconds(moment.seconds), searchedAt: moment.searchedAt, image: null, pieceImage: null }))
        .filter((moment) => !traceMomentExpired(moment, now))
        .slice(-TRACE_MAX_MOMENTS),
    }));
}

/** Ajoute des entrées venues des builds 7-8 : une publication déjà tracée garde sa trace, et reçoit seulement les
 * moments qu'elle n'avait pas. */
export function mergeTraces(index: TraceIndex, incoming: readonly TraceEntry[], now: number): { index: TraceIndex; dropped: string[] } {
  let entries = [...index.entries];
  for (const entry of incoming) {
    const existing = entries.find((other) => other.key === entry.key);
    if (!existing) {
      entries.push(entry);
      continue;
    }
    const known = new Set(existing.moments.map((moment) => moment.searchId));
    const merged = { ...existing, addedAt: Math.min(existing.addedAt, entry.addedAt), moments: [...entry.moments.filter((moment) => !known.has(moment.searchId)), ...existing.moments] };
    entries = entries.map((other) => (other.key === entry.key ? merged : other));
  }
  const pruned = pruneTraces({ ...index, entries }, now);
  return { index: pruned.index, dropped: pruned.dropped };
}

// ---- Ce que voient les écrans ----

/** L'affiche de « Mes vidéos » : la copie du moment le plus récent qui en a une ; sinon la photo de boutique de la
 * pièce trouvée la plus récente ; sinon la marque de la plateforme (son nom écrit, jamais son logo). */
export function tracePoster(entry: Pick<TraceEntry, "moments">): { kind: "moment"; image: TraceImage } | { kind: "piece"; piece: TracePieceImage } | { kind: "mark" } {
  const newestFirst = [...entry.moments].sort((a, b) => b.searchedAt - a.searchedAt);
  const withImage = newestFirst.find((moment) => moment.image);
  if (withImage?.image) return { kind: "moment", image: withImage.image };
  const withPiece = newestFirst.find((moment) => moment.pieceImage);
  if (withPiece?.pieceImage) return { kind: "piece", piece: withPiece.pieceImage };
  return { kind: "mark" };
}

/** La vue d'une trace pour « Mes vidéos », sa feuille et Réglages. `imageUri` : l'adresse d'une copie du moment
 * présente et entière sur le téléphone, ou null. */
export function traceView(entry: TraceEntry, imageUri: (image: TraceImage) => string | null): KeptMedia {
  // Une copie disparue du téléphone (iOS a vidé le cache) : la photo de boutique de ce moment prend sa place.
  const poster = tracePoster({ moments: entry.moments.map((moment) => (moment.image && imageUri(moment.image) === null ? { ...moment, image: null } : moment)) });
  const newest = [...entry.moments].sort((a, b) => b.searchedAt - a.searchedAt)[0] ?? null;
  return {
    id: entry.key,
    url: entry.url,
    platform: entry.platform,
    creatorHandle: entry.creatorHandle,
    kind: entry.kind,
    pieces: entry.moments.length,
    posterUri: poster.kind === "moment" ? imageUri(poster.image) : null,
    pieceImage: poster.kind === "piece" ? poster.piece : null,
    expiresAt: traceExpiresAt(entry),
    bytes: entry.moments.reduce((sum, moment) => sum + (moment.image?.bytes ?? 0), 0),
    lastSearchId: newest?.searchId ?? null,
  };
}

/** Ce que le lecteur rouvre pour « Une autre pièce de cette vidéo » : le lien, l'instant, l'élément et la copie du
 * moment (entourable tout de suite, pendant que le lecteur officiel se charge), si elle est encore sur le téléphone —
 * une copie jetable faite pour le lecteur (traceForSearch avec `opened`), jamais le fichier gardé lui-même. */
export interface MomentTrace {
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
  kind: LibraryKind;
  searchId: string;
  seconds: number | null;
  itemIndex: number;
  image: { uri: string; width: number | null; height: number | null } | null;
}

/** Ce que le lecteur donne au moment de la recherche (lib/use-moment-trace.ts) ; tout est facultatif sauf le lien et
 * la recherche. */
export interface TraceInput {
  url: string;
  searchId: string;
  seconds?: number | null;
  itemIndex?: number;
  kind?: LibraryKind | null;
  creatorHandle?: string | null;
  /** L'image posée sur laquelle la personne a entouré (sur le téléphone) : copiée, jamais déplacée. */
  imageUri?: string | null;
  imageSize?: { width: number; height: number } | null;
  pieceImage?: TracePieceImage | null;
}

/** La trace d'une recherche montrée (règle pure) : seulement une recherche lancée depuis un lecteur (sources
 * `tiktok_player`, `instagram_player`), du même lien que le lecteur ouvert (`url`, s'il est donné). L'instant et
 * l'élément : ceux de l'image cherchée (`shot`), sinon ceux donnés au lancement (`saved`, saveMomentImage), sinon la
 * seconde du brouillon. L'image : celle donnée au lancement, sinon l'image cherchée du brouillon (l'image entière sur
 * laquelle la personne a entouré, jamais recadrée). La photo de boutique : celle de la première pièce trouvée. */
export function traceInputFromShown(
  draft: { localImageUri: string | null; imageSize: { width: number; height: number } | null; video?: { url: string; creatorHandle: string | null; source: string; momentSeconds: number | null } | null },
  search: { id: string; matches?: readonly { imageUrl?: string | null; imageHdUrl?: string | null }[] | null },
  context: {
    url?: string | null;
    shot?: { itemIndex: number; seconds: number | null; kind?: LibraryKind | null } | null;
    saved?: { uri: string; seconds?: number | null; itemIndex?: number; width?: number | null; height?: number | null } | null;
  } = {}
): TraceInput | null {
  const video = draft.video;
  if (!video || !PLAYER_SPOT_SOURCES.includes(video.source) || !isSearchId(search.id)) return null;
  const link = libraryKey(video.url);
  if (!link) return null;
  if (context.url) {
    const opened = libraryKey(context.url);
    if (!opened || opened.key !== link.key) return null;
  }
  const { shot, saved } = context;
  const rawIndex = shot?.itemIndex ?? saved?.itemIndex ?? 0;
  const itemIndex = Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : 0;
  const seconds = traceSeconds(shot ? shot.seconds : saved?.seconds !== undefined ? saved.seconds : video.momentSeconds);
  const first = search.matches?.find((match) => httpsUrl(match.imageUrl)) ?? null;
  const imageSize = saved ? (saved.width && saved.height ? { width: saved.width, height: saved.height } : null) : draft.imageSize;
  return {
    url: link.url,
    searchId: search.id,
    seconds,
    itemIndex,
    kind: shot?.kind ?? null,
    creatorHandle: video.creatorHandle,
    imageUri: saved?.uri ?? draft.localImageUri,
    imageSize,
    pieceImage: first ? { url: httpsUrl(first.imageUrl)!, hdUrl: httpsUrl(first.imageHdUrl) } : null,
  };
}

/** Les paramètres à repasser au lecteur du même lien pour y revenir (router.dismissTo remplace TOUS ses paramètres) :
 * son `url` tel quel (l'écran n'est pas remonté) et son `lien` résolu s'il l'a posé. */
export interface PlayerBelowParams {
  url: string;
  lien?: string;
}

/** Jamais deux vues web empilées (plan du build 9, 2.3) : le lecteur le plus proche sous l'écran affiché, dans la pile
 * de l'app. S'il montre le même lien, ses paramètres (on y revient, router.dismissTo) ; sinon null (un nouveau lecteur
 * s'ouvre ; un lecteur d'un autre lien, plus bas, n'est jamais visé : dismissTo s'arrêterait au plus proche). Le lien
 * comparé : le `lien` résolu que le lecteur a posé dans la pile (playerLinkParam), sinon son `url` — un lien court
 * TikTok (vm., vt., tiktok.com/t/) ou un lien /share/ d'Instagram n'est comparable qu'une fois résolu. */
export function samePlayerBelow(state: { index?: number; routes: readonly { name: string; params?: object }[] } | null | undefined, url: string): PlayerBelowParams | null {
  if (!state || !Array.isArray(state.routes)) return null;
  const target = libraryKey(url);
  if (!target) return null;
  const top = typeof state.index === "number" ? state.index : state.routes.length - 1;
  for (let i = top - 1; i >= 0; i--) {
    const route = state.routes[i];
    if (!route || route.name !== PLAYER_ROUTE) continue;
    const params = route.params as { url?: unknown; lien?: unknown } | undefined;
    const opened = params?.url;
    if (typeof opened !== "string") return null;
    const lien = typeof params?.lien === "string" && libraryKey(params.lien.trim()) ? params.lien : null;
    if (libraryKey((lien ?? opened).trim())?.key !== target.key) return null;
    return lien ? { url: opened, lien } : { url: opened };
  }
  return null;
}

/** Le `lien` que le lecteur pose dans ses paramètres de route (lib/use-moment-trace.ts) une fois son lien résolu,
 * pour que samePlayerBelow le reconnaisse même ouvert par un lien court : l'adresse publique, ou null (lien pas encore
 * résolu, adresse inconnue, ou déjà posé). */
export function playerLinkParam(resolvedUrl: string | null | undefined, current: unknown): string | null {
  if (typeof resolvedUrl !== "string") return null;
  const link = libraryKey(resolvedUrl.trim());
  if (!link) return null;
  return current === link.url ? null : link.url;
}
