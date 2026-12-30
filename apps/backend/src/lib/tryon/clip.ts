// Vérifie une vidéo filmée par le membre sans la décoder : MP4 ou MOV, et sa
// durée, lue par le serveur dans l'en-tête du fichier (jamais celle que l'app
// annonce, qui fixerait le prix). Un tel fichier est une suite de boîtes
// « taille, nom, contenu » ; seules celles qui disent le format, la durée et
// la piste vidéo sont lues (ftyp, moov/mvhd, moov/trak).
// Prudence : le fichier vient de l'extérieur. Toute taille est vérifiée avant
// d'être suivie, le nombre de boîtes et d'entrées lues est borné, et la durée
// annoncée est recoupée avec celle de la piste, le nombre de ses images et sa
// liste de montage (elst, qui peut rejouer dix secondes soixante fois). Un
// fichier en morceaux (« moof ») est refusé : l'en-tête n'en dit qu'un bout.
// Avant l'envoi au fournisseur, tout ce qui n'est pas l'image est effacé dans
// le fichier même (prepareClip) : lieu, modèle de l'iPhone, date, son.
import type { ClipType } from "./live.js";

/** Poids d'une vidéo au plus : 25 Mo (10 s en 1080p pèsent 10 à 20 Mo). */
export const CLIP_MAX_BYTES = 25 * 1024 * 1024;
export const CLIP_MIN_SECONDS = 1;
/** 10 s demandées, avec la marge du doigt sur le bouton. */
export const CLIP_MAX_SECONDS = 11;
/** Secondes comptées au plus : la marge est offerte. */
export const CLIP_MAX_BILLED_SECONDS = 10;
/** Images d'avant le début d'une vidéo recoupée, encore dans la piste. */
const TRACK_SLACK_SECONDS = 5;
/** Ralenti d'un iPhone : 240 images par seconde, rien au-delà. */
const MAX_FRAMES_PER_SECOND = 240;
const MAX_BOXES = 2_000;
const MAX_TIME_ENTRIES = 10_000;
/** Écart toléré entre la liste de montage et la durée annoncée. */
const EDIT_SLACK_SECONDS = 0.5;
/** Une vidéo en morceaux : la suite n'est pas décrite par l'en-tête. */
const FRAGMENTS = new Set(["moof", "styp", "sidx", "ssix", "mfra"]);
/** Vitesse normale d'un montage (nombre à virgule fixe 16.16). */
const NORMAL_RATE = 0x10000;

// Ce qui reste d'un fichier avant son envoi ; toute autre boîte est effacée.
const KEPT_IN_FILE = new Set(["ftyp", "moov", "mdat"]);
const KEPT_IN_TRACK = new Set(["tkhd", "edts", "mdia"]);
const KEPT_IN_MEDIA = new Set(["mdhd", "hdlr", "minf"]);
const KEPT_IN_MEDIA_INFO = new Set(["vmhd", "hdlr", "dinf", "stbl"]);
const KEPT_IN_SAMPLES = new Set(["stsd", "stts", "ctts", "cslg", "stss", "stps", "stsc", "stsz", "stco", "co64", "sdtp", "sbgp", "sgpd"]);

const QUICKTIME_BRAND = "qt  ";
const MP4_BRANDS = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "MSNV", "hvc1", "3gp4", "3gp5", "3gp6"]);

export type ClipReading = { ok: true; type: ClipType; seconds: number; billedSeconds: number } | { ok: false; problem: "unreadable" | "duration" };

interface Box {
  type: string;
  /** Où commence la boîte (sa taille), puis son contenu. */
  header: number;
  start: number;
  end: number;
}

class UnreadableClip extends Error {}

class BoxReader {
  private seen = 0;

  constructor(private readonly bytes: Buffer) {}

  /** Les boîtes entre deux positions, chacune entièrement contenue. */
  children(from: number, to: number): Box[] {
    const boxes: Box[] = [];
    let at = from;
    // Certains fichiers QuickTime finissent une liste par quatre octets à zéro.
    while (to - at >= 8) {
      if ((this.seen += 1) > MAX_BOXES) throw new UnreadableClip();
      let size = this.bytes.readUInt32BE(at);
      let header = 8;
      if (size === 1) {
        if (to - at < 16) throw new UnreadableClip();
        const large = this.bytes.readBigUInt64BE(at + 8);
        if (large > BigInt(this.bytes.length)) throw new UnreadableClip();
        size = Number(large);
        header = 16;
      } else if (size === 0) {
        size = to - at;
      }
      if (size < header || size > to - at) throw new UnreadableClip();
      boxes.push({ type: this.bytes.toString("latin1", at + 4, at + 8), header: at, start: at + header, end: at + size });
      at += size;
    }
    return boxes;
  }

  only(boxes: readonly Box[], type: string): Box {
    const found = boxes.filter((box) => box.type === type);
    if (found.length !== 1) throw new UnreadableClip();
    return found[0]!;
  }

  child(box: Box, type: string): Box {
    return this.only(this.children(box.start, box.end), type);
  }

  /** Échelle et durée de mvhd ou de mdhd (même disposition), versions 0 et 1. */
  duration(box: Box): { scale: number; seconds: number } {
    const wide = box.end - box.start >= 1 && this.bytes[box.start] === 1;
    const at = box.start + (wide ? 20 : 12);
    if (at + (wide ? 12 : 8) > box.end) throw new UnreadableClip();
    const scale = this.bytes.readUInt32BE(at);
    const units = wide ? Number(this.bytes.readBigUInt64BE(at + 4)) : this.bytes.readUInt32BE(at + 4);
    // « Durée inconnue » s'écrit en mettant tous les bits à 1 ; une vidéo en morceaux annonce 0.
    if (scale === 0 || units === 0 || (!wide && units === 0xffffffff)) throw new UnreadableClip();
    return { scale, seconds: units / scale };
  }

  /** Images d'une piste et leur durée totale, d'après la table stts. */
  samples(box: Box, scale: number): { frames: number; seconds: number } {
    if (box.end - box.start < 8) throw new UnreadableClip();
    const entries = this.bytes.readUInt32BE(box.start + 4);
    if (entries > MAX_TIME_ENTRIES || box.start + 8 + entries * 8 > box.end) throw new UnreadableClip();
    let frames = 0;
    let units = 0;
    for (let entry = 0; entry < entries; entry += 1) {
      const count = this.bytes.readUInt32BE(box.start + 8 + entry * 8);
      frames += count;
      units += count * this.bytes.readUInt32BE(box.start + 12 + entry * 8);
    }
    return { frames, seconds: units / scale };
  }

  /** « vide », « soun », « meta »… : ce que contient une piste. */
  trackKind(trak: Box): string {
    const hdlr = this.child(this.child(trak, "mdia"), "hdlr");
    if (hdlr.end - hdlr.start < 12) throw new UnreadableClip();
    return this.bytes.toString("latin1", hdlr.start + 8, hdlr.start + 12);
  }

  /** Nombre d'entrées d'un tableau, vérifié : `size` octets chacune, à partir de `from`. */
  private entries(box: Box, from: number, size: number): number {
    if (box.end - box.start < from) throw new UnreadableClip();
    const count = this.bytes.readUInt32BE(box.start + from - 4);
    if (count > MAX_TIME_ENTRIES || box.start + from + count * size > box.end) throw new UnreadableClip();
    return count;
  }

  /** Durée de la liste de montage d'une piste, vides compris ; 0 sans liste. */
  editedUnits(trak: Box): number {
    const edts = this.children(trak.start, trak.end).filter((box) => box.type === "edts");
    if (edts.length === 0) return 0;
    const elst = this.child(this.only(edts, "edts"), "elst");
    const wide = elst.end - elst.start >= 1 && this.bytes[elst.start] === 1;
    const size = wide ? 20 : 12;
    const count = this.entries(elst, 8, size);
    let units = 0;
    for (let entry = 0; entry < count; entry += 1) {
      const at = elst.start + 8 + entry * size;
      units += wide ? Number(this.bytes.readBigUInt64BE(at)) : this.bytes.readUInt32BE(at);
      // Ralentie ou figée, une seconde filmée en vaudrait plusieurs.
      if (this.bytes.readUInt32BE(at + size - 4) !== NORMAL_RATE) throw new UnreadableClip();
    }
    return units;
  }

  /** Le poids de chaque image, dans l'ordre (stsz). */
  sampleSizes(stbl: Box): number[] {
    const stsz = this.child(stbl, "stsz");
    if (stsz.end - stsz.start < 12) throw new UnreadableClip();
    const same = this.bytes.readUInt32BE(stsz.start + 4);
    if (same !== 0) {
      const count = this.bytes.readUInt32BE(stsz.start + 8);
      if (count > MAX_TIME_ENTRIES) throw new UnreadableClip();
      return new Array<number>(count).fill(same);
    }
    const count = this.entries(stsz, 12, 4);
    return Array.from({ length: count }, (_, index) => this.bytes.readUInt32BE(stsz.start + 12 + index * 4));
  }

  /** Où sont rangées les images dans le fichier (stco ou co64, stsc, stsz), dans l'ordre. */
  sampleRanges(stbl: Box): { from: number; to: number }[] {
    const sizes = this.sampleSizes(stbl);
    const tables = this.children(stbl.start, stbl.end).filter((box) => box.type === "stco" || box.type === "co64");
    if (tables.length !== 1) throw new UnreadableClip();
    const table = tables[0]!;
    const wide = table.type === "co64";
    const chunks = this.entries(table, 8, wide ? 8 : 4);
    const stsc = this.child(stbl, "stsc");
    const groups = this.entries(stsc, 8, 12);
    const ranges: { from: number; to: number }[] = [];
    let sample = 0;
    let group = 0;
    for (let chunk = 0; chunk < chunks && sample < sizes.length; chunk += 1) {
      while (group + 1 < groups && this.bytes.readUInt32BE(stsc.start + 8 + (group + 1) * 12) <= chunk + 1) group += 1;
      if (group >= groups) throw new UnreadableClip();
      const inChunk = this.bytes.readUInt32BE(stsc.start + 12 + group * 12);
      const from = wide ? Number(this.bytes.readBigUInt64BE(table.start + 8 + chunk * 8)) : this.bytes.readUInt32BE(table.start + 8 + chunk * 4);
      let to = from;
      for (const last = Math.min(sample + inChunk, sizes.length); sample < last; sample += 1) to += sizes[sample]!;
      if (to > this.bytes.length) throw new UnreadableClip();
      ranges.push({ from, to });
    }
    if (sample < sizes.length) throw new UnreadableClip();
    return ranges.sort((a, b) => a.from - b.from);
  }

  /** Efface une boîte sans déplacer les autres : « free », et des zéros. */
  blank(box: Box): void {
    this.bytes.write("free", box.header + 4, "latin1");
    this.bytes.fill(0, box.start, box.end);
  }

  /** Efface toutes les boîtes sauf celles-ci. */
  keep(box: Box, kept: ReadonlySet<string>): Box[] {
    const boxes = this.children(box.start, box.end);
    for (const child of boxes) if (!kept.has(child.type)) this.blank(child);
    return boxes.filter((child) => kept.has(child.type));
  }

  /** Efface les dates de création et de modification (mvhd, tkhd, mdhd). */
  clearDates(box: Box): void {
    const wide = this.bytes[box.start] === 1;
    this.bytes.fill(0, box.start + 4, Math.min(box.start + (wide ? 20 : 12), box.end));
  }
}

function read(bytes: Buffer): { type: ClipType; seconds: number; trackSeconds: number; editedSeconds: number; frames: number } {
  const reader = new BoxReader(bytes);
  const top = reader.children(0, bytes.length);
  const ftyp = top[0];
  if (ftyp?.type !== "ftyp" || ftyp.end - ftyp.start < 8) throw new UnreadableClip();
  const major = bytes.toString("latin1", ftyp.start, ftyp.start + 4);
  if (major !== QUICKTIME_BRAND && !MP4_BRANDS.has(major)) throw new UnreadableClip();
  if (top.some(({ type }) => FRAGMENTS.has(type))) throw new UnreadableClip();

  const moov = reader.only(top, "moov");
  const inside = reader.children(moov.start, moov.end);
  if (inside.some(({ type }) => type === "mvex")) throw new UnreadableClip();
  const movie = reader.duration(reader.only(inside, "mvhd"));
  const tracks = inside.filter((box) => box.type === "trak" && reader.trackKind(box) === "vide");
  if (tracks.length !== 1) throw new UnreadableClip();
  const trak = tracks[0]!;
  const mdia = reader.child(trak, "mdia");
  const media = reader.duration(reader.child(mdia, "mdhd"));
  const stbl = reader.child(reader.child(mdia, "minf"), "stbl");
  const times = reader.samples(reader.child(stbl, "stts"), media.scale);
  // Des images rangées sans durée seraient lues quand même.
  if (times.frames === 0 || reader.sampleSizes(stbl).length > times.frames) throw new UnreadableClip();
  return {
    type: major === QUICKTIME_BRAND ? "video/quicktime" : "video/mp4",
    seconds: movie.seconds,
    trackSeconds: Math.max(media.seconds, times.seconds),
    editedSeconds: reader.editedUnits(trak) / movie.scale,
    frames: times.frames,
  };
}

/** Le format, la durée et les secondes comptées d'une vidéo ; sinon ce qui ne
 * va pas. Comptées : la plus longue des durées lues, arrondie au-dessus (la
 * marge du doigt, au-delà de 10 s, est offerte ; pas le reste d'une piste). */
export function readClip(bytes: Buffer): ClipReading {
  let clip: ReturnType<typeof read>;
  try {
    clip = read(bytes);
  } catch (error) {
    // RangeError : une lecture hors du fichier, jamais attendue, jamais une panne.
    if (error instanceof UnreadableClip || error instanceof RangeError) return { ok: false, problem: "unreadable" };
    throw error;
  }
  if (clip.seconds < CLIP_MIN_SECONDS || clip.seconds > CLIP_MAX_SECONDS) return { ok: false, problem: "duration" };
  const trackLimit = clip.seconds + TRACK_SLACK_SECONDS;
  if (clip.trackSeconds > trackLimit || clip.frames > trackLimit * MAX_FRAMES_PER_SECOND) return { ok: false, problem: "duration" };
  if (clip.editedSeconds > clip.seconds + EDIT_SLACK_SECONDS) return { ok: false, problem: "duration" };
  const longest = Math.max(clip.seconds, clip.trackSeconds, clip.editedSeconds);
  const billedSeconds = longest <= CLIP_MAX_SECONDS ? Math.min(Math.ceil(longest), CLIP_MAX_BILLED_SECONDS) : Math.ceil(longest);
  return { ok: true, type: clip.type, seconds: clip.seconds, billedSeconds };
}

/** Efface du fichier, sur place, tout ce qui n'est pas l'image filmée. Les
 * tailles et les adresses ne changent pas : la vidéo reste lisible telle quelle. */
function anonymize(bytes: Buffer): void {
  const reader = new BoxReader(bytes);
  const top = reader.children(0, bytes.length);
  const moov = reader.only(top, "moov");
  const inside = reader.children(moov.start, moov.end);
  const trak = reader.only(inside.filter((box) => box.type === "trak" && reader.trackKind(box) === "vide"), "trak");
  const stbl = reader.child(reader.child(reader.child(trak, "mdia"), "minf"), "stbl");
  const images = reader.sampleRanges(stbl);

  // Les données : seules restent celles des images (ni son, ni lieu, ni rien d'oublié entre deux).
  for (const mdat of top.filter(({ type }) => type === "mdat")) {
    let at = mdat.start;
    for (const { from, to } of images) {
      if (to <= at) continue;
      if (from >= mdat.end) break;
      if (from > at) bytes.fill(0, at, from);
      at = Math.min(to, mdat.end);
    }
    bytes.fill(0, at, mdat.end);
  }

  // L'en-tête : la piste vidéo seule, sans ses dates.
  for (const box of top) if (!KEPT_IN_FILE.has(box.type)) reader.blank(box);
  for (const box of inside) {
    if (box.type === "mvhd") reader.clearDates(box);
    else if (box.header !== trak.header) reader.blank(box);
  }
  for (const box of reader.keep(trak, KEPT_IN_TRACK)) {
    if (box.type === "tkhd") reader.clearDates(box);
    if (box.type !== "mdia") continue;
    for (const part of reader.keep(box, KEPT_IN_MEDIA)) {
      if (part.type === "mdhd") reader.clearDates(part);
      if (part.type === "minf") reader.keep(part, KEPT_IN_MEDIA_INFO).filter(({ type }) => type === "stbl").forEach((table) => reader.keep(table, KEPT_IN_SAMPLES));
    }
  }
}

/** Lit une vidéo et la prépare pour le fournisseur : lieu, appareil, dates et
 * son effacés (la photo, elle, est ré-encodée : même promesse). Un fichier
 * qu'on ne sait pas nettoyer est refusé, jamais envoyé tel quel. */
export function prepareClip(bytes: Buffer): ClipReading {
  const reading = readClip(bytes);
  if (!reading.ok) return reading;
  try {
    anonymize(bytes);
    return reading;
  } catch (error) {
    if (error instanceof UnreadableClip || error instanceof RangeError) return { ok: false, problem: "unreadable" };
    throw error;
  }
}
