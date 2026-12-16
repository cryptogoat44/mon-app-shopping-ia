// Build 11, croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience » n° 25) : une raison d'ouvrir Spotter sans vidéo, qui remplit aussi l'accueil d'un nouveau membre.
// Toucher une pièce ouvre sa page (GET /api/video-links/piece) : ses boutiques, sans nouvelle recherche ni crédit.
//
// Lecture seule des tables des migrations 0038 et 0039 (AUCUNE migration) ; route GET /api/video-links/most-spotted
// (routes/videoLinks.ts), derrière l'interrupteur MOST_SPOTTED_ENABLED, ÉTEINT par défaut, et seulement avec
// VIDEO_FOUND_PIECES_ENABLED (la page de la pièce).
//
// Les règles (les mêmes garde-fous que la mémoire des vidéos, lib/videoMemory.ts) :
// - la période : les spots et les « C'est bien cette pièce » des MOST_SPOTTED_DAYS derniers jours ;
// - une pièce (clé « même page ») ne compte pour une vidéo qu'une fois trouvée dans cette vidéo par au moins
//   VIDEO_MEMORY_MIN_MEMBERS membres distincts (la règle qui la montre déjà aux autres sous la vidéo) : une recherche
//   isolée n'est jamais visible ; les confirmations ne comptent que sur ces vidéos-là ;
// - « N fois » : les membres distincts qui l'ont trouvée ou confirmée pendant la période, toutes vidéos comprises ;
//   montrée seulement à partir de MOST_SPOTTED_MIN_MEMBERS membres ;
// - comptes suspendus écartés (leurs spots et leurs confirmations), résultats trouvés avec les mots tapés d'une
//   personne jamais montrés, boutiques masquées par le fondateur ou très suspectes écartées (lib/shopTrust.ts, comme
//   l'écran Résultat), lien affilié avec sa mention ;
// - l'ordre : membres, puis confirmations, puis récence — jamais d'après une commission.
// Ce qui sort d'ici : jamais aucun nom ni identifiant de membre, de spot, de recherche ni de résultat ; seulement la
// pièce, le nombre de membres et l'adresse publique de la vidéo où elle a été le plus trouvée.
// Le classement est le même pour tous les membres : calculé au plus une fois toutes les MOST_SPOTTED_CACHE_MS, gardé
// en mémoire du serveur (une seule lecture à la fois), jamais par membre.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { MostSpottedPiece } from "@monapp/shared-types";
import { env } from "../env.js";
import { fetchAffiliateUrls, isAffiliateLink } from "./affiliateLinks.js";
import { keptMatchRows } from "./searchRows.js";
import { parseDbRows, webUrlOrNull } from "./validation.js";
import { videoFoundPiecesEnabled } from "./videoFoundPieces.js";
import { VIDEO_MEMORY_MIN_MEMBERS } from "./videoMemory.js";

/** La période comptée, en jours. */
export const MOST_SPOTTED_DAYS = 7;
/** Membres distincts au moins pour qu'une pièce soit classée (plus que la règle des deux membres d'une vidéo). */
export const MOST_SPOTTED_MIN_MEMBERS = 3;
/** Pièces rendues au plus. */
export const MOST_SPOTTED_LIMIT = 10;
/** Spots lus au plus, les plus récents de la période (tenue en charge). */
export const MOST_SPOTTED_SPOTS_MAX = 2_000;
/** Confirmations lues au plus, les plus récentes de la période. */
export const MOST_SPOTTED_CONFIRMATIONS_MAX = 5_000;
/** Le classement est recalculé au plus toutes les 15 minutes. */
export const MOST_SPOTTED_CACHE_MS = 15 * 60_000;
/** Candidates relues (boutique, origine) avant d'en garder MOST_SPOTTED_LIMIT. */
const CANDIDATES_MAX = 3 * MOST_SPOTTED_LIMIT;
/** Taille des paquets d'identifiants d'un filtre « in » (adresse de la requête bornée). */
const CHUNK = 50;
const DAY_MS = 24 * 60 * 60_000;

/** La route répond-elle ? Les deux interrupteurs (seule la valeur exacte "true" les allume, env.ts). */
export function mostSpottedEnabled(): boolean {
  return env.MOST_SPOTTED_ENABLED && videoFoundPiecesEnabled();
}

export interface RankSpot {
  id: string;
  userId: string;
  videoId: string;
  createdAt: string;
}
export interface RankItem {
  spotId: string;
  productKey: string;
  productMatchId: string;
}
export interface RankConfirmation {
  userId: string;
  videoId: string;
  productKey: string;
}
/** Une pièce classée (usage interne : contient des identifiants, jamais rendus tels quels). */
export interface RankedPiece {
  productKey: string;
  /** Sa ligne de résultat la plus récente, dans la vidéo choisie. */
  productMatchId: string;
  /** La vidéo où elle a été trouvée par le plus de membres (puis la plus récente). */
  videoId: string;
  /** Membres distincts qui l'ont trouvée ou confirmée. */
  members: number;
  /** Confirmations de membres qui ne l'ont pas trouvée eux-mêmes. */
  confirmations: number;
  lastSeenAt: string;
}

const time = (iso: string): number => {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
};

/** Le classement, d'après les spots de la période (comptes suspendus déjà retirés par l'appelant), leurs éléments et
 * les confirmations. Logique PURE : toutes les pièces classées, dans l'ordre (l'appelant les relit et en garde
 * MOST_SPOTTED_LIMIT). */
export function rankMostSpotted(input: { spots: readonly RankSpot[]; items: readonly RankItem[]; confirmations: readonly RankConfirmation[] }): RankedPiece[] {
  const spotById = new Map(input.spots.map((spot) => [spot.id, spot]));
  // Par vidéo et par pièce : qui l'a trouvée, quand, et sa ligne de résultat la plus récente.
  const perVideo = new Map<string, { videoId: string; productKey: string; finders: Set<string>; latest: number; latestIso: string; matchId: string }>();
  for (const item of input.items) {
    const spot = spotById.get(item.spotId);
    if (!spot) continue;
    const id = `${spot.videoId}|${item.productKey}`;
    const at = time(spot.createdAt);
    const entry = perVideo.get(id);
    if (!entry) {
      perVideo.set(id, { videoId: spot.videoId, productKey: item.productKey, finders: new Set([spot.userId]), latest: at, latestIso: spot.createdAt, matchId: item.productMatchId });
      continue;
    }
    entry.finders.add(spot.userId);
    if (at > entry.latest || (at === entry.latest && item.productMatchId < entry.matchId)) {
      entry.latest = at;
      entry.latestIso = spot.createdAt;
      entry.matchId = item.productMatchId;
    }
  }
  const confirmersOf = new Map<string, Set<string>>();
  for (const confirmation of input.confirmations) {
    const id = `${confirmation.videoId}|${confirmation.productKey}`;
    const set = confirmersOf.get(id) ?? new Set<string>();
    set.add(confirmation.userId);
    confirmersOf.set(id, set);
  }

  // Toutes vidéos comprises, seulement celles où la pièce passe la règle des deux membres.
  const perKey = new Map<string, { finders: Set<string>; confirmers: Set<string>; best: { videoId: string; finders: number; latest: number; matchId: string } | null; latest: number; latestIso: string }>();
  for (const [id, entry] of perVideo) {
    if (entry.finders.size < VIDEO_MEMORY_MIN_MEMBERS) continue;
    const piece = perKey.get(entry.productKey) ?? { finders: new Set<string>(), confirmers: new Set<string>(), best: null, latest: 0, latestIso: entry.latestIso };
    for (const user of entry.finders) piece.finders.add(user);
    for (const user of confirmersOf.get(id) ?? []) piece.confirmers.add(user);
    const best = piece.best;
    if (
      !best ||
      entry.finders.size > best.finders ||
      (entry.finders.size === best.finders && (entry.latest > best.latest || (entry.latest === best.latest && entry.videoId < best.videoId)))
    ) {
      piece.best = { videoId: entry.videoId, finders: entry.finders.size, latest: entry.latest, matchId: entry.matchId };
    }
    if (entry.latest >= piece.latest) {
      piece.latest = entry.latest;
      piece.latestIso = entry.latestIso;
    }
    perKey.set(entry.productKey, piece);
  }

  const ranked: RankedPiece[] = [];
  for (const [productKey, piece] of perKey) {
    // Une confirmation ne compte que d'un membre qui ne l'a pas trouvée lui-même (dans aucune de ces vidéos) ;
    // chaque membre ne compte qu'une fois, qu'il l'ait trouvée, confirmée, ou les deux.
    const confirmations = [...piece.confirmers].filter((user) => !piece.finders.has(user)).length;
    const members = piece.finders.size + confirmations;
    if (!piece.best || members < MOST_SPOTTED_MIN_MEMBERS) continue;
    ranked.push({ productKey, productMatchId: piece.best.matchId, videoId: piece.best.videoId, members, confirmations, lastSeenAt: piece.latestIso });
  }
  ranked.sort(
    (a, b) =>
      b.members - a.members ||
      b.confirmations - a.confirmations ||
      time(b.lastSeenAt) - time(a.lastSeenAt) ||
      (a.productKey < b.productKey ? -1 : a.productKey > b.productKey ? 1 : 0)
  );
  return ranked;
}

const SPOT_ROWS = z.array(z.object({ id: z.guid(), user_id: z.guid(), video_source_id: z.guid(), created_at: z.string() }));
const ITEM_ROWS = z.array(z.object({ video_spot_id: z.guid(), product_match_id: z.guid(), product_key: z.string().regex(/^[0-9a-f]{64}$/) }));
const CONFIRMATION_ROWS = z.array(z.object({ user_id: z.guid(), video_source_id: z.guid(), product_key: z.string().regex(/^[0-9a-f]{64}$/) }));
const USER_ROWS = z.array(z.object({ user_id: z.guid() }));
const SOURCE_ROWS = z.array(z.object({ id: z.guid(), canonical_url: z.string() }));
// numeric : un nombre, ou un texte selon le pilote de la base.
const PRICE = z.union([z.string(), z.number()]).nullable();
const MATCH_ROWS = z.array(
  z.object({
    id: z.guid(),
    product_name: z.string(),
    brand: z.string().nullable(),
    image_url: z.string(),
    image_hd_url: z.string().nullable().optional(),
    price_min: PRICE,
    currency: z.string().nullable(),
    merchant_name: z.string().nullable(),
    merchant_url: z.string(),
    origin: z.string().nullable().optional(),
  })
);
const MATCH_COLUMNS = "id, product_name, brand, image_url, image_hd_url, price_min, currency, merchant_name, merchant_url, origin";

function chunks<T>(values: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += CHUNK) out.push(values.slice(i, i + CHUNK));
  return out;
}

const priceOf = (value: string | number | null): number | null => {
  if (value === null) return null;
  const price = Number(value);
  return Number.isFinite(price) ? price : null;
};

/** Le classement, lu dans la base (sans la mémoire du serveur). Lecture impossible : DatabaseReadError. */
export async function computeMostSpotted(fastify: FastifyInstance, now: number = Date.now()): Promise<MostSpottedPiece[]> {
  const db = fastify.supabaseAdmin;
  const since = new Date(now - MOST_SPOTTED_DAYS * DAY_MS).toISOString();
  const spots = parseDbRows(
    SPOT_ROWS,
    await db.from("video_spots").select("id, user_id, video_source_id, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(MOST_SPOTTED_SPOTS_MAX),
    "Les plus spottées : spots"
  );
  if (spots.length === 0) return [];
  const confirmations = parseDbRows(
    CONFIRMATION_ROWS,
    await db
      .from("video_item_confirmations")
      .select("user_id, video_source_id, product_key")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(MOST_SPOTTED_CONFIRMATIONS_MAX),
    "Les plus spottées : confirmations"
  );
  // Comptes suspendus : ni leurs spots, ni leurs confirmations ne comptent tant que la suspension dure.
  const suspended = new Set<string>();
  for (const part of chunks([...new Set([...spots.map((spot) => spot.user_id), ...confirmations.map((row) => row.user_id)])])) {
    for (const row of parseDbRows(USER_ROWS, await db.from("suspensions").select("user_id").in("user_id", part), "Les plus spottées : suspensions")) suspended.add(row.user_id);
  }
  const kept = spots.filter((spot) => !suspended.has(spot.user_id));
  const items: { video_spot_id: string; product_match_id: string; product_key: string }[] = [];
  for (const part of chunks(kept.map((spot) => spot.id))) {
    items.push(...parseDbRows(ITEM_ROWS, await db.from("video_spot_items").select("video_spot_id, product_match_id, product_key").in("video_spot_id", part), "Les plus spottées : éléments"));
  }
  const ranked = rankMostSpotted({
    spots: kept.map((spot) => ({ id: spot.id, userId: spot.user_id, videoId: spot.video_source_id, createdAt: spot.created_at })),
    items: items.map((item) => ({ spotId: item.video_spot_id, productKey: item.product_key, productMatchId: item.product_match_id })),
    confirmations: confirmations.filter((row) => !suspended.has(row.user_id)).map((row) => ({ userId: row.user_id, videoId: row.video_source_id, productKey: row.product_key })),
  }).slice(0, CANDIDATES_MAX);
  if (ranked.length === 0) return [];

  const rows = parseDbRows(
    MATCH_ROWS,
    await db
      .from("product_matches")
      .select(MATCH_COLUMNS)
      .in(
        "id",
        ranked.map((piece) => piece.productMatchId)
      ),
    "Les plus spottées : résultats"
  );
  // Jamais un résultat trouvé avec les mots tapés d'une personne ; un lien web ordinaire ; pas une boutique masquée.
  const byId = new Map(rows.filter((row) => row.origin !== "words" && webUrlOrNull(row.merchant_url) !== null && keptMatchRows([row]).length === 1).map((row) => [row.id, row]));
  const sources = new Map(
    parseDbRows(
      SOURCE_ROWS,
      await db
        .from("video_sources")
        .select("id, canonical_url")
        .in("id", [...new Set(ranked.map((piece) => piece.videoId))]),
      "Les plus spottées : vidéos"
    ).map((row) => [row.id, row.canonical_url])
  );
  const shown = ranked.filter((piece) => byId.has(piece.productMatchId) && webUrlOrNull(sources.get(piece.videoId) ?? null) !== null).slice(0, MOST_SPOTTED_LIMIT);
  const affiliateUrls = await fetchAffiliateUrls(
    fastify,
    shown.map((piece) => piece.productMatchId)
  );
  return shown.map((piece) => {
    const row = byId.get(piece.productMatchId)!;
    const affiliateUrl = affiliateUrls.get(row.id) ?? null;
    return {
      productKey: piece.productKey,
      productName: row.product_name,
      brand: row.brand,
      imageUrl: row.image_hd_url ?? row.image_url,
      priceMin: priceOf(row.price_min),
      currency: row.currency?.trim() || null,
      merchantName: row.merchant_name,
      merchantUrl: affiliateUrl ?? row.merchant_url,
      isAffiliate: isAffiliateLink(affiliateUrl, row.merchant_url),
      members: piece.members,
      videoUrl: sources.get(piece.videoId)!,
    };
  });
}

let cached: { at: number; pieces: MostSpottedPiece[] } | null = null;
let pending: Promise<MostSpottedPiece[]> | null = null;

/** Le classement, depuis la mémoire du serveur s'il a moins de MOST_SPOTTED_CACHE_MS ; sinon relu (une seule lecture à
 * la fois, partagée). Un échec n'est pas gardé : la demande suivante relit. Lecture impossible : DatabaseReadError. */
export async function readMostSpotted(fastify: FastifyInstance, now: () => number = Date.now): Promise<MostSpottedPiece[]> {
  const at = now();
  if (cached && at - cached.at >= 0 && at - cached.at < MOST_SPOTTED_CACHE_MS) return cached.pieces;
  pending ??= computeMostSpotted(fastify, at)
    .then((pieces) => {
      cached = { at, pieces };
      return pieces;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Tests seulement : oublie le classement gardé. */
export function resetMostSpottedCache(): void {
  cached = null;
  pending = null;
}
