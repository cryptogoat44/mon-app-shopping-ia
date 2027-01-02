// Dans quel pays est ce membre ? (lot « États-Unis », 30 décembre 2026,
// migration 0073). UNE seule réponse pour tout ce qui dépend du pays :
// l'essayage, les statistiques d'usage et l'âge minimum. Les listes de pays :
// src/listes/paysReglementes.ts et MINIMUM_AGE_BY_COUNTRY (paquet partagé).
//
// Les signes, un seul suffit pour refuser :
// 1. le pays de son App Store (X-Store-Country, app iPhone seulement) ;
// 2. la région réglée sur le téléphone ou le navigateur (X-App-Region, ou la
//    région de la langue) ;
// 3. le pays de ses recherches : en anglais sans région, les États-Unis ;
// 4. le dernier pays connu de son compte (member_country) : il vaut aussi sur
//    le site, et pour un achat signalé par un réseau, qui arrive sans pays.
// JAMAIS l'adresse IP (règle du projet) : quelqu'un qui change la région de
// son téléphone ET le pays de son App Store n'est donc pas reconnu.
//
// Sans la migration 0073 : les signes 1 à 3 seulement.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { STORE_COUNTRY_HEADER } from "@monapp/shared-types";
import { PAYS_SANS_ESSAYAGE, PAYS_SANS_STATISTIQUES, PAYS_VIDEO_ET_MIROIR } from "../listes/paysReglementes.js";
import { rulingCountry } from "./countryCodes.js";
import { deviceCountry, headerCountry, requestLocale, searchLocaleFor } from "./locale.js";
import { schemaAbsent, type SchemaState } from "./schemaState.js";

type CountryDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;
type Headers = Pick<FastifyRequest, "headers">;

const CACHE_MS = 5 * 60_000;
const MEMBERS_MAX = 5_000;
const ROW = z.object({ country: z.string() });

/** Le dernier pays lu ou écrit, par membre ; null : aucun. */
const known = new Map<string, { country: string | null; at: number }>();
/** Sans 0073 : relu au bout de 5 minutes. */
let absentAt = 0;

const ruling = (found: readonly (string | null)[]) => [...new Set(found.flatMap((country) => (country === null ? [] : [rulingCountry(country)])))];

/** Ce que l'appareil dit lui-même : l'App Store d'abord, puis la région réglée. */
const deviceCountries = (request: Headers) => ruling([headerCountry(request, STORE_COUNTRY_HEADER), deviceCountry(request)]);

/** Tout ce que dit cette demande, pays des recherches compris. */
export function requestCountries(request: Headers): string[] {
  return ruling([...deviceCountries(request), requestLocale(request) === "en" ? searchLocaleFor(request).country.toUpperCase() : null]);
}

function remember(userId: string, country: string | null): void {
  if (known.size >= MEMBERS_MAX) known.clear();
  known.set(userId, { country, at: Date.now() });
}

/** Le pays gardé pour ce compte ; null : aucun, ou base sans 0073. Base muette : une erreur. */
export async function storedCountry(fastify: CountryDatabase, userId: string): Promise<string | null> {
  const cached = known.get(userId);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.country;
  if (Date.now() - absentAt < CACHE_MS) return null;
  const { data, error } = await fastify.supabaseAdmin.from("member_country").select("country").eq("user_id", userId).maybeSingle();
  if (schemaAbsent(error)) {
    absentAt = Date.now();
    return null;
  }
  if (error) throw new Error("Pays du membre illisible");
  const row = ROW.safeParse(data);
  const country = row.success ? row.data.country : null;
  remember(userId, country);
  return country;
}

/** Tous les signes : ceux de la demande, puis le compte. */
export async function memberCountries(fastify: CountryDatabase, request: Headers, userId: string): Promise<string[]> {
  const stored = await storedCountry(fastify, userId);
  return [...new Set([...requestCountries(request), ...(stored === null ? [] : [stored])])];
}

const closed = (list: readonly string[], countries: readonly string[]) => countries.some((country) => list.includes(country));

/** L'essayage est-il fermé pour ce membre ? Pays illisible : oui, dans le doute. */
export async function tryonClosedFor(fastify: CountryDatabase, request: Headers, userId: string): Promise<boolean> {
  if (closed(PAYS_SANS_ESSAYAGE, requestCountries(request))) return true;
  try {
    return closed(PAYS_SANS_ESSAYAGE, await memberCountries(fastify, request, userId));
  } catch (error) {
    fastify.log.error({ error }, "Essayage : pays du membre illisible");
    return true;
  }
}

/** La vidéo et le miroir (Decart) sont-ils fermés pour ce membre ? Ouverts
 * seulement si l'essayage l'est, qu'un pays est connu, et que tous les signes
 * disent un pays de la liste. Aucun signe, ou pays illisible : fermés. */
export async function videoAndMirrorClosedFor(fastify: CountryDatabase, request: Headers, userId: string): Promise<boolean> {
  if (await tryonClosedFor(fastify, request, userId)) return true;
  try {
    const countries = await memberCountries(fastify, request, userId);
    return countries.length === 0 || countries.some((country) => !PAYS_VIDEO_ET_MIROIR.includes(country));
  } catch (error) {
    fastify.log.error({ error }, "Essayage : pays du membre illisible");
    return true;
  }
}

/** Les statistiques d'usage sont-elles fermées dans un de ces pays ? */
export function usageStatsClosedIn(countries: readonly string[]): boolean {
  return closed(PAYS_SANS_STATISTIQUES, countries);
}

/** … et pour ce membre ? Pays illisible : oui, dans le doute (rien n'est demandé ni noté). */
export async function usageStatsClosedFor(fastify: CountryDatabase, request: Headers, userId: string): Promise<boolean> {
  if (usageStatsClosedIn(requestCountries(request))) return true;
  try {
    return usageStatsClosedIn(await memberCountries(fastify, request, userId));
  } catch (error) {
    fastify.log.error({ error }, "Statistiques d'usage : pays du membre illisible");
    return true;
  }
}

/** Le pays à noter avec une action : celui que l'appareil envoie, null s'il
 * n'en dit rien, false là où les statistiques sont fermées (rien n'est noté). */
export function statsCountry(request: Headers): string | null | false {
  return usageStatsClosedIn(requestCountries(request)) ? false : deviceCountry(request);
}

/** Retient le pays d'un membre (à l'ouverture de l'app et à l'inscription).
 * L'app iPhone connaît le pays de l'App Store : elle remplace le pays gardé. Le
 * site ne peut qu'ajouter un pays où quelque chose est fermé, jamais en effacer
 * un. L'anglais sans région n'est pas retenu : c'est une supposition, qui ne vaut
 * que pour la demande en cours. Renvoie vrai si le membre vient d'entrer dans un pays sans statistiques :
 * ce qui a été noté avant est alors à effacer. Ne lève jamais d'erreur. */
export async function noteMemberCountry(fastify: CountryDatabase, request: Headers, userId: string): Promise<boolean> {
  const countries = deviceCountries(request);
  const restricted = countries.find((country) => PAYS_SANS_ESSAYAGE.includes(country) || PAYS_SANS_STATISTIQUES.includes(country));
  const country = restricted ?? countries[0];
  if (country === undefined) return false;
  try {
    const before = await storedCountry(fastify, userId);
    if (before === country || Date.now() - absentAt < CACHE_MS) return false;
    const replace = restricted !== undefined || headerCountry(request, STORE_COUNTRY_HEADER) !== null;
    const { data, error } = await fastify.supabaseAdmin.rpc("member_country_seen", { p_user_id: userId, p_country: country, p_replace: replace });
    if (error || typeof data !== "string") throw new Error("Pays du membre non enregistré");
    remember(userId, data);
    return data === country && usageStatsClosedIn([country]);
  } catch (error) {
    fastify.log.warn({ error }, "Pays du membre : non retenu, nouvel essai à la prochaine ouverture");
    return false;
  }
}

/** La base a-t-elle 0073 ? (export des données, demandes de retrait). Jamais mémorisé : ces lectures sont rares. */
export async function countrySchemaState(fastify: CountryDatabase): Promise<SchemaState> {
  const { error } = await fastify.supabaseAdmin.from("member_country").select("country").limit(0);
  return !error ? "ready" : schemaAbsent(error) ? "absent" : "unknown";
}

/** Tests seulement. */
export function resetMemberCountries(): void {
  known.clear();
  absentAt = 0;
}
