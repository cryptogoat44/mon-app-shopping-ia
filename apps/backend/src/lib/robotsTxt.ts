// Le fichier robots.txt d'une boutique (vérification des prix la nuit,
// lib/nightPrices.ts) : une lecture automatique, sans membre qui regarde,
// respecte ce que la boutique demande aux robots. Règles du standard
// (RFC 9309) :
// - le groupe qui nomme notre robot (BRAND_HTTP_TOKEN) s'il existe, sinon
//   celui de tous les robots (« * ») ; plusieurs groupes pour le même nom se
//   cumulent ;
// - la règle la plus longue gagne ; à longueur égale, « Allow » gagne ; « * »
//   et « $ » compris ; aucune règle : permis ;
// - pas de fichier (404…) : permis ; fichier refusé (401, 403), demandes
//   limitées (429), panne ou réponse absente : rien n'est lu cette nuit.
// « Crawl-delay » (hors standard, mais courant) est respecté aussi.
// Aucune expression régulière tirée du fichier : la comparaison avance sans
// jamais revenir en arrière sans fin.
import { BRAND_HTTP_TOKEN } from "./brand.js";
import { IMAGE_REQUEST_HEADERS, PublicImageError, openPublicUrl, type Resolver } from "./publicImage.js";

/** Au-delà, la suite du fichier n'est pas lue (le standard demande 500 Ko au moins). */
export const ROBOTS_MAX_BYTES = 512 * 1024;
export const ROBOTS_TIMEOUT_MS = 6_000;

export interface RobotsRule {
  allow: boolean;
  path: string;
}

/** Ce qui vaut pour notre robot. */
export interface RobotsRules {
  rules: RobotsRule[];
  /** Secondes demandées entre deux lectures, ou null. */
  delay: number | null;
}

export const ROBOTS_ALLOW_ALL: RobotsRules = { rules: [], delay: null };
export const ROBOTS_REFUSE_ALL: RobotsRules = { rules: [{ allow: false, path: "/" }], delay: null };

interface Group {
  agents: string[];
  rules: RobotsRule[];
  delay: number | null;
}

/** Une adresse et une règle écrites pareil : les signes non ASCII encodés, les codes « %xx » en capitales. */
function normalizedPath(path: string): string {
  return path.replace(/[^\x21-\x7e]+/g, (part) => encodeURI(part)).replace(/%[0-9a-f]{2}/gi, (code) => code.toUpperCase());
}

/** Les règles du fichier pour le robot `token`. Pure. */
export function parseRobots(text: string, token: string = BRAND_HTTP_TOKEN): RobotsRules {
  const groups: Group[] = [];
  let current: Group | null = null;
  let naming = false;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = raw.split("#", 1)[0]!;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (!current || !naming) {
        current = { agents: [], rules: [], delay: null };
        groups.push(current);
      }
      naming = true;
      // « Nom/1.0 » nomme le robot « Nom ».
      current.agents.push(value.split("/", 1)[0]!.trim().toLowerCase());
      continue;
    }
    if (!current) continue;
    if (field === "allow" || field === "disallow") {
      naming = false;
      // Vide : aucune règle (« Disallow: » permet tout).
      if (value !== "") current.rules.push({ allow: field === "allow", path: normalizedPath(value) });
    } else if (field === "crawl-delay") {
      naming = false;
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.delay = Math.max(current.delay ?? 0, seconds);
    }
  }
  const named = groups.filter((group) => group.agents.includes(token.toLowerCase()));
  const chosen = named.length > 0 ? named : groups.filter((group) => group.agents.includes("*"));
  const delays = chosen.map((group) => group.delay).filter((delay): delay is number => delay !== null);
  return { rules: chosen.flatMap((group) => group.rules), delay: delays.length > 0 ? Math.max(...delays) : null };
}

/** Le chemin suit-il la règle ? « * » : n'importe quoi ; « $ » à la fin : la fin exacte. */
function matchesRule(path: string, rule: string): boolean {
  const exact = rule.endsWith("$");
  const parts = (exact ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(parts[0]!)) return false;
  let at = parts[0]!.length;
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i]!;
    // Dernier morceau d'une règle « $ » : il doit finir le chemin.
    if (exact && i === parts.length - 1) return path.length - part.length >= at && path.endsWith(part);
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !exact || at === path.length;
}

/** Notre robot peut-il lire cette page ? Pure ; adresse illisible : non. */
export function robotsAllow(robots: RobotsRules, pageUrl: string): boolean {
  let path: string;
  try {
    const url = new URL(pageUrl);
    path = normalizedPath(`${url.pathname}${url.search}`);
  } catch {
    return false;
  }
  let best: RobotsRule | null = null;
  for (const rule of robots.rules) {
    if (!matchesRule(path, rule.path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

/** Le robots.txt du site de `pageUrl`, avec les garde-fous de
 * lib/publicImage.ts (https, adresses publiques, 3 redirections au plus). Ne
 * lève jamais d'erreur : dans le doute, rien n'est permis. */
export async function fetchRobots(pageUrl: string, resolver?: Resolver): Promise<RobotsRules> {
  try {
    const address = new URL("/robots.txt", pageUrl).toString();
    const headers = { accept: "text/plain,*/*;q=0.5", "user-agent": IMAGE_REQUEST_HEADERS["user-agent"] };
    const { response } = await openPublicUrl(address, headers, AbortSignal.timeout(ROBOTS_TIMEOUT_MS), resolver);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of response) {
        chunks.push(chunk as Buffer);
        size += (chunk as Buffer).length;
        if (size >= ROBOTS_MAX_BYTES) break;
      }
    } finally {
      response.destroy();
    }
    return parseRobots(Buffer.concat(chunks).subarray(0, ROBOTS_MAX_BYTES).toString("utf8"));
  } catch (error) {
    const status = error instanceof PublicImageError ? (error.status ?? null) : null;
    // Pas de fichier : la boutique ne demande rien aux robots.
    if (status !== null && status >= 400 && status < 500 && ![401, 403, 429, 451].includes(status)) return ROBOTS_ALLOW_ALL;
    return ROBOTS_REFUSE_ALL;
  }
}
