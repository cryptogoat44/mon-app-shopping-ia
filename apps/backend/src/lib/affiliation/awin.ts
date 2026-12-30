// Affiliation, réseau Awin : les programmes qui ont accepté Spotto, relus
// toutes les 6 heures par l'API d'Awin (gratuite). Le fondateur n'a rien à
// recopier : une boutique qui l'accepte compte dans les 6 heures, une boutique
// qui part ne compte plus.
//
// Sources (30 décembre 2026) : help.awin.com/apidocs/get-program-information
// et …/get-program-information-details-for-publisher. ⚠️ Lues par extraits,
// jamais essayées avec un vrai compte : chaque champ est vérifié ici, et ce
// qui n'est pas clair laisse le lien direct. Avant d'allumer, lancer
// scripts/verifier-affiliation.ts, qui montre ce qu'Awin répond.
//
// Un programme ne compte que si :
// - il est rejoint (la demande « relationship=joined ») et son détail ne dit
//   pas le contraire ;
// - il est actif (`status`, absent ou « active ») et pas « offline » ;
// - la boutique permet les liens vers une page précise (`deeplinkEnabled`
//   vrai) : sinon, le membre arriverait sur l'accueil ;
// - il donne au moins un site accepté (`validDomains`, ou `displayUrl`).
// 20 appels par minute au plus chez Awin : un toutes les 3,5 secondes ici.
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { programmeDomain, setReadProgrammes, type Programme } from "./programmes.js";

export const AWIN_REFRESH_MS = 6 * 60 * 60_000;
export const AWIN_CALL_GAP_MS = 3_500;
/** Le détail d'un programme (liens profonds permis, sites) est gardé un jour. */
export const AWIN_DETAILS_MS = 24 * 60 * 60_000;
const API = "https://api.awin.com";
const TIMEOUT_MS = 20_000;
const PROGRAMMES_MAX = 2_000;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const word = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

export interface AwinAccount {
  publisherId: string;
  token: string;
}

/** Ce qu'on a compris d'un programme ; `why` : pourquoi il ne sert pas. */
export interface AwinProgramme {
  id: number;
  name: string;
  domains: string[];
  french: boolean;
  why: "inactive" | "not_joined" | "no_deep_link" | "deep_link_unknown" | "no_domain" | null;
}

/** Les sites acceptés, écrits en liste d'objets, en liste de textes ou en objet. */
export function awinDomains(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : isRow(value) ? Object.values(value).flat() : [];
  return [...new Set(entries.flatMap((entry) => programmeDomain(isRow(entry) ? entry.domain : entry) ?? []))];
}

/** Un programme de la liste et son détail (null : pas de réponse lisible). null : ligne illisible. */
export function readAwinProgramme(row: unknown, details: unknown): AwinProgramme | null {
  if (!isRow(row)) return null;
  const id = Number(row.id ?? row.advertiserId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const top = isRow(details) ? details : {};
  const info = isRow(top.programmeInfo) ? { ...top, ...top.programmeInfo } : top;
  const name = typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 80) : `programme ${id}`;
  const listed = awinDomains(row.validDomains);
  const detailed = listed.length > 0 ? listed : awinDomains(info.validDomains);
  const shown = programmeDomain(row.displayUrl);
  const domains = detailed.length > 0 ? detailed : shown ? [shown] : [];
  const status = word(row.status);
  const membership = word(info.membershipStatus);
  const why =
    (status !== "" && status !== "active") || word(info.linkStatus) === "offline"
      ? "inactive"
      : membership !== "" && membership !== "joined"
        ? "not_joined"
        : info.deeplinkEnabled === false
          ? "no_deep_link"
          : info.deeplinkEnabled !== true
            ? "deep_link_unknown"
            : domains.length === 0
              ? "no_domain"
              : null;
  const region = isRow(row.primaryRegion) ? row.primaryRegion : {};
  return { id, name, domains, french: word(region.countryCode) === "fr", why };
}

/** Le lien d'Awin vers une page. `cons=1` : seul un membre qui a accepté le
 * suivi des achats reçoit un lien affilié (consent.ts) ; Awin demande de
 * toujours le dire. */
export function awinLink(advertiserId: number, publisherId: string, page: string, ref: string): string {
  return `https://www.awin1.com/cread.php?awinmid=${advertiserId}&awinaffid=${publisherId}&clickref=${ref}&cons=1&ued=${encodeURIComponent(page)}`;
}

export interface AwinTools {
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());

async function ask(account: AwinAccount, path: string, tools: AwinTools): Promise<unknown> {
  const response = await (tools.fetch ?? fetch)(`${API}/publishers/${account.publisherId}/${path}`, {
    headers: { authorization: `Bearer ${account.token}`, accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) throw new AwinError(response.status);
  return response.json();
}

/** Refus ou panne d'Awin : le numéro de la réponse, jamais la clé ni l'adresse. */
export class AwinError extends Error {
  constructor(readonly status: number) {
    super(`Awin a répondu ${status}`);
  }
}

const details = new Map<number, { at: number; value: unknown }>();

/** Tous les programmes rejoints, avec ce qu'on en a compris (lève AwinError si la liste ne vient pas). */
export async function readAwinProgrammes(account: AwinAccount, tools: AwinTools = {}): Promise<AwinProgramme[]> {
  const now = tools.now ?? Date.now;
  const rows = await ask(account, "programmes?relationship=joined", tools);
  if (!Array.isArray(rows)) throw new Error("Réponse d'Awin illisible");
  const programmes: AwinProgramme[] = [];
  for (const row of rows.slice(0, PROGRAMMES_MAX)) {
    const first = readAwinProgramme(row, null);
    if (!first) continue;
    let known = details.get(first.id);
    if (!known || now() - known.at >= AWIN_DETAILS_MS) {
      await (tools.wait ?? pause)(AWIN_CALL_GAP_MS);
      try {
        known = { at: now(), value: await ask(account, `programmedetails?advertiserId=${first.id}`, tools) };
        details.set(first.id, known);
      } catch (error) {
        // Clé refusée ou trop d'appels : inutile d'insister pour les suivants.
        if (error instanceof AwinError && [401, 403, 429].includes(error.status)) throw error;
      }
    }
    programmes.push(readAwinProgramme(row, known?.value ?? null)!);
  }
  return programmes;
}

/** Les programmes prêts à servir ; à site égal, celui de la France d'abord. */
export function usableAwinProgrammes(programmes: readonly AwinProgramme[], publisherId: string): Programme[] {
  return programmes
    .filter((programme) => programme.why === null)
    .sort((a, b) => Number(b.french) - Number(a.french) || a.id - b.id)
    .map((programme) => ({
      network: "awin",
      name: programme.name,
      domains: programme.domains,
      link: (page, ref) => awinLink(programme.id, publisherId, page, ref),
    }));
}

/** Le compte Awin, s'il est renseigné. */
export function awinAccount(): AwinAccount | null {
  const { AWIN_PUBLISHER_ID: publisherId, AWIN_API_TOKEN: token } = env;
  return publisherId && token ? { publisherId, token } : null;
}

let timer: NodeJS.Timeout | null = null;
let running: Promise<void> | null = null;

/** Une relecture. En panne : les programmes connus servent encore (26 heures au plus). */
export function refreshAwin(fastify: Pick<FastifyInstance, "log">, account: AwinAccount, tools: AwinTools = {}): Promise<void> {
  running ??= readAwinProgrammes(account, tools)
    .then((programmes) => {
      const usable = usableAwinProgrammes(programmes, account.publisherId);
      setReadProgrammes(usable, (tools.now ?? Date.now)());
      fastify.log.info({ joined: programmes.length, usable: usable.length }, "Affiliation : programmes Awin relus");
    })
    .catch((error: unknown) => {
      fastify.log.warn({ status: error instanceof AwinError ? error.status : null, name: error instanceof Error ? error.name : null }, "Affiliation : programmes Awin illisibles, les derniers connus servent encore");
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Démarre la relecture (server.ts). Interrupteur éteint ou compte absent : rien. */
export function startAwin(fastify: Pick<FastifyInstance, "log">, tools: AwinTools = {}): boolean {
  const account = env.AFFILIATE_ENABLED ? awinAccount() : null;
  if (!account || timer) return false;
  void refreshAwin(fastify, account, tools);
  timer = setInterval(() => void refreshAwin(fastify, account, tools), AWIN_REFRESH_MS);
  timer.unref?.();
  return true;
}

/** Tests seulement. */
export async function resetAwin(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  while (running) await running;
  details.clear();
}
