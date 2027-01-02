// Affiliation : le seul endroit qui fabrique un lien affilié (demande du
// fondateur, 30 décembre 2026 : « tout soit prêt dès que je suis affilié »).
//
// Règles, dans cet ordre :
// - ouvrir la boutique passe TOUJOURS avant la commission : au moindre doute
//   (programme inconnu, arrêté, plus relu depuis 26 heures, page d'un autre
//   site, lien trop long), le lien direct de la boutique ;
// - la base ne garde que des liens directs. Le lien affilié est posé au
//   moment de répondre (replyLinks.ts) : un programme qui s'arrête ne laisse
//   aucun lien cassé derrière lui ;
// - rien qui dise qui est le membre dans un lien : la référence du clic est un
//   numéro tiré au hasard, renouvelé chaque mois (rewards.ts, le seul moyen de
//   rendre un bonus), ou à défaut l'empreinte de la page, la même pour tous ;
//   celle de la pièce est chiffrée (pieceReference.ts) ;
// - une commission ne change jamais ni les propositions, ni leur ordre : ce
//   fichier n'est lu par aucun classement (tests/affiliation.test.ts) ;
// - jamais un site de « Seconde main de luxe » : sa feuille dit qu'aucun de
//   ses liens n'est affilié ;
// - le serveur ne suit jamais lui-même un lien affilié (ce serait un faux clic).
//
// INTERRUPTEUR : AFFILIATE_ENABLED (src/env.ts), éteint par défaut.
import { createHash } from "node:crypto";
import { NOMS_DES_RESEAUX, PROGRAMMES_AFFILIATION, type ProgrammeAffilie, type Reseau } from "../../listes/programmesAffiliation.js";
import { SITES_DE_REVENTE } from "../../listes/secondeMainDeLuxe.js";
import { isGoogleLink, isTrackingParam, siteOf } from "../../services/matchFilters.js";
import { WEB_URL_MAX_LENGTH } from "../validation.js";

/** Un programme qui a accepté Spotto. */
export interface Programme {
  network: Reseau;
  name: string;
  /** Sites acceptés par la boutique (sans « www. ») ; leurs sous-domaines sont compris. */
  domains: readonly string[];
  /** Le lien du réseau vers cette page, avec la référence du clic, et celle de la pièce s'il y en a une. */
  link: (page: string, ref: string, piece: string | null) => string;
}

/** Au-delà, les programmes relus d'un réseau ne valent plus : liens directs. */
export const PROGRAMMES_FRESH_MS = 26 * 60 * 60_000;

const RESALE_DOMAINS: ReadonlySet<string> = new Set(SITES_DE_REVENTE.map((site) => siteOf(new URL(site.recherche.replace("{mots}", "x")).hostname).domain));

/** « https://www.Exemple.com/fr », « *.exemple.com » → « exemple.com » ; null si ce n'est pas un nom de site. */
export function programmeDomain(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#:].*$/, "")
    .replace(/^\*\./, "")
    .replace(/^www\./, "");
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) ? host : null;
}

function fromList(entry: ProgrammeAffilie): Programme {
  return {
    network: entry.reseau,
    name: entry.boutique,
    domains: entry.adresses,
    link: (page, ref, piece) => entry.lien.replace("{ref}", ref).replace("{piece}", piece ?? "").replace("{page}", () => encodeURIComponent(page)),
  };
}

const LISTED = PROGRAMMES_AFFILIATION.map(fromList);

let listed: readonly Programme[] = LISTED;
/** Programmes relus chez un réseau (Awin), avec l'heure de lecture. */
let read: { at: number; programmes: readonly Programme[] } | null = null;

/** Remplace d'un coup les programmes lus chez Awin. */
export function setReadProgrammes(programmes: readonly Programme[], at: number = Date.now()): void {
  read = { at, programmes };
}

/** Tests seulement : la liste écrite à la main, et l'oubli de tout le reste. */
export function resetProgrammes(list: readonly ProgrammeAffilie[] = PROGRAMMES_AFFILIATION): void {
  listed = list.map(fromList);
  read = null;
}

/** Les programmes utilisables maintenant : la liste d'abord (choisie à la main), puis ceux relus depuis moins de 26 heures. */
export function activeProgrammes(now: number = Date.now()): readonly Programme[] {
  return read !== null && now - read.at < PROGRAMMES_FRESH_MS ? [...listed, ...read.programmes] : listed;
}

/** Le programme de ce site : le nom le plus précis l'emporte (« fr.exemple.com » avant « exemple.com ») ; à égalité, le premier. */
export function programmeOf(host: string, now: number = Date.now()): Programme | null {
  const site = host.toLowerCase().replace(/^www\./, "");
  let best: { programme: Programme; length: number } | null = null;
  for (const programme of activeProgrammes(now)) {
    for (const domain of programme.domains) {
      if ((site === domain || site.endsWith(`.${domain}`)) && domain.length > (best?.length ?? 0)) best = { programme, length: domain.length };
    }
  }
  return best?.programme ?? null;
}

/** Tous les sites dont le lien peut être affilié maintenant, avec le nom du réseau que leur lien prendrait. */
export function affiliateSites(now: number = Date.now()): { site: string; network: string }[] {
  const domains = new Set(activeProgrammes(now).flatMap((programme) => programme.domains));
  return [...domains].flatMap((site) => {
    const programme = RESALE_DOMAINS.has(siteOf(site).domain) ? null : programmeOf(site, now);
    return programme ? [{ site, network: NOMS_DES_RESEAUX[programme.network] }] : [];
  });
}

/** La référence du clic quand il n'y en a pas d'autre : une empreinte courte de la page, sans rien du membre. */
export function clickReference(page: string): string {
  return `s${createHash("sha256").update(page).digest("hex").slice(0, 16)}`;
}

/** La page sans les paramètres de suivi d'une autre publicité (« utm_source=google »…), qui feraient compter l'achat ailleurs. */
function withoutTracking(url: URL): string {
  const extra = [...new Set(url.searchParams.keys())].filter(isTrackingParam);
  if (extra.length === 0) return url.href;
  const page = new URL(url.href);
  for (const name of extra) page.searchParams.delete(name);
  return page.href;
}

/** Le lien affilié vers cette page de boutique, ou null : ouvrir le lien direct.
 * `reference` : celle des récompenses du membre (rewards.ts) ; sans elle, l'empreinte de la page.
 * `piece` : celle de la pièce, pour l'ajouter aux achats du membre une fois payée (pieceReference.ts). */
export function affiliateLinkFor(merchantUrl: string | null | undefined, now: number = Date.now(), reference: string | null = null, piece: string | null = null): string | null {
  if (!merchantUrl) return null;
  let url: URL;
  try {
    url = new URL(merchantUrl);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "") return null;
  if (isGoogleLink(merchantUrl) || RESALE_DOMAINS.has(siteOf(url.hostname).domain)) return null;
  const programme = programmeOf(url.hostname, now);
  if (!programme) return null;
  const page = withoutTracking(url);
  const link = programme.link(page, reference ?? clickReference(page), piece);
  return link.length <= WEB_URL_MAX_LENGTH ? link : null;
}
